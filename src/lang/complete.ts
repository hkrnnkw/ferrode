// 入力の候補

import { PART_NAMES, PARTS } from '../dsp/parts.ts';
import { type Analysis, listContents } from './analyze.ts';
import {
  findMeaning,
  findStageWord,
  getFuncParams,
  formatSignature,
  collectTrackSounds,
  makeTrackCard,
} from './describe.ts';
import { DEFS, PARAMS } from './modules.ts';
import { getStageRoot, listFormerNames } from './names.ts';
import { getEntry, ROUTES, STAGES } from './parser.ts';
import type { Track } from './program.ts';
import {
  type Place,
  type Spot,
  type TrackLine,
  CHAIN,
  countWords,
  findDefinition,
  isTrack,
  findStatement,
  findTrackPlace,
} from './place.ts';
import type { Kind } from './syntax.ts';
import {
  type Entry,
  AMBIENT_WORDS,
  ARG_WORDS,
  ARP_WORDS,
  FUNC_WORDS,
  KEYWORDS,
  PARAM_WORDS,
  SCALE_WORDS,
  SETTING_WORDS,
  SIGNAL_WORDS,
  STAGE_WORDS,
} from './words.ts';

const has = Object.hasOwn;
const isKind = (s: string): s is Kind => (DEFS as readonly string[]).includes(s);
/** 引数の並び。初期値がなければ必須 */
type Arguments = readonly { name: string; value?: number | undefined }[];

const OUTSIDE_FX = ['freq', 'vel']; // fx の式では使えない値

/** 候補のもと */
interface Item {
  label: string;
  kind: string;
  text: string;
  /** 入れる文字。¦ の所にカーソルを置く。なければ label */
  insert?: string;
  /** 選ぶと import を足すファイル */
  bring?: string;
}
/** 候補。caret は挿入した後のカーソルの位置(insert の中) */
export interface Choice extends Item {
  insert: string;
  caret: number;
}
export interface Choices {
  from: number;
  to: number;
  items: Choice[];
  /** まだ何も打っていなくても見せてよい場所か */
  eager: boolean;
}
type Found = { items: Item[]; eager?: boolean } | null;
/** 説明文を別の言語に直す関数 */
type Say = (text: string) => string;

const NAMES: Record<Kind, string> = { synth: 'sound', fx: 'effect', fn: 'function' };

/** 名前で探し、合うものがなければ説明の言葉から探す(reverb と打つと hall や room が出る)。行頭では新しい名前を打つことが多いので、名前だけで探す */
function match(items: Item[], q: string, meaning: boolean, say: Say): Item[] {
  const s = q.toLowerCase();
  const computeScore = (it: Item) => {
    const n = it.label.toLowerCase();
    if (n.startsWith(s)) return 0;
    if (s.length > 1 && listFormerNames(n.replace(/=$/, '')).some(old => old.startsWith(s))) return 1;
    if (s.length > 1 && n.includes(s)) return 1;
    if (meaning && s.length > 2 && ` ${it.text ?? ''}`.toLowerCase().includes(` ${s}`)) return 2;
    if (meaning && s.length > 1 && /[^\x00-\x7f]/.test(s) && say(it.text ?? '').includes(s)) return 2;
    if (s.length > 2 && [...n].reduce((i, c) => (c === s[i] ? i + 1 : i), 0) === s.length) return 3;
    return -1;
  };
  const found = items.map((it, i): [number, number, Item] => [computeScore(it), i, it]).filter(([k]) => k >= 0);
  const named = found.some(([k]) => k < 2);
  return found
    .filter(([k]) => !named || k !== 2)
    .sort((x, y) => x[0] - y[0] || x[1] - y[1])
    .map(x => x[2]);
}

const FAR = 256; // 書きかけの言葉を、カーソルから何字までさかのぼって探すか
/** pos に入る言葉の候補。say を渡すと、その言語の言葉でも探せる */
export function complete(a: Analysis, pos: number, say: Say = x => x): Choices | null {
  const { src } = a;
  const st = findStatement(src, pos);
  if (!st) return null;
  const path = st.kind === 'import';
  const before =
    (path ? /[\p{L}\p{N}_/-]*$/u : /[\p{L}_][\p{L}\p{N}_]*$/u).exec(src.slice(Math.max(0, pos - FAR), pos))?.[0] ?? '';
  const from = pos - before.length;
  const to = pos + ((path ? /^[\p{L}\p{N}_/-]*/u : /^[\p{L}\p{N}_]*/u).exec(src.slice(pos))?.[0].length ?? 0);
  if (/[\p{N}.#]$/u.test(src.slice(0, from))) return null; // 数や音名の途中
  const found = findCandidates(a, st, from, src.slice(to));
  if (!found) return null;
  const items = match(found.items, before, st.kind !== 'start', say).map(({ insert = '', ...it }) => {
    const text = insert || it.label;
    const cut = text.indexOf('¦');
    return { ...it, insert: text.replace('¦', ''), caret: cut < 0 ? text.length : cut };
  });
  return items.length ? { from, to, items, eager: !!found.eager } : null;
}

const makeWordItems = (kind: string, table: Record<string, Entry>): Item[] =>
  Object.entries(table).map(([label, [, text]]) => ({ label, kind, text }));
const appendSpace = (it: Item, rest: string): Item => (/^[ \t]/.test(rest) ? it : { ...it, insert: `${it.label} ¦` });

function findCandidates(a: Analysis, st: Place, from: number, rest: string): Found {
  const { src } = a;
  const tracks = [...a.program.tracks.values()];
  const makeTrackItem = (t: Track): Item => ({
    label: t.name,
    kind: t.bus ? 'bus' : 'track',
    text: makeTrackCard(a, t.name)?.example ?? '',
  });
  if (st.kind === 'start') {
    if (from !== (st.word ? st.from : from) || src.lastIndexOf('\n', from - 1) + 1 !== from) return null;
    return {
      items: [
        ...(a.file ? [] : makeWordItems('setting', SETTING_WORDS)),
        ...makeWordItems('statement', KEYWORDS).filter(it => !a.file || isKind(it.label) || it.label === 'import'),
      ].map(it => appendSpace(it, rest)),
    };
  }
  if (isTrack(st)) {
    if (from < st.body) return null;
    const voiced = [...src.slice(st.body, from).matchAll(/[\p{L}_][\p{L}\p{N}_]*/gu)].some(m =>
      a.program.synths.has(m[0]),
    );
    return findTrackCandidates(a, st, { ...findTrackPlace(src, st.body, from), voiced }, rest, tracks, makeTrackItem);
  }
  if (isKind(st.kind)) return findExprCandidates(a, st, from, rest);
  const head = src.slice(st.from, from);
  if (st.kind === 'import') return findImportItems(a, head, rest);
  if (st.kind === 'scale') return findScaleItems(countWords(head) - 1);
  if (st.kind === 'scene' && head.includes('='))
    return {
      eager: false,
      items: [{ label: 'all', kind: 'scene', text: 'Every track' }, ...tracks.filter(t => !t.bus).map(makeTrackItem)],
    };
  if (st.kind === 'song')
    return {
      eager: true,
      items: [...a.program.scenes].map(([label, s]) => ({ label, kind: 'scene', text: [...s].join(' ') })),
    };
  return null;
}

/** import の後は、ファイルとフォルダ。from の左では、右のファイルが定義している名前 */
function findImportItems(a: Analysis, head: string, rest: string): Found {
  const paths = [...a.files.keys()].filter(p => p !== a.file);
  const folders = [...new Set(paths.filter(p => p.includes('/')).map(p => p.slice(0, p.lastIndexOf('/'))))].filter(
    p => !paths.includes(p),
  );
  const makeFileItem = (path: string): Item => ({
    label: path,
    kind: a.files.has(path) ? 'file' : 'folder',
    text: `Defines: ${listContents(a, path)
      .map(d => d.name)
      .join(' ')}`,
  });
  const all = [...paths.sort(), ...folders.sort()].map(makeFileItem);
  if (/\sfrom\s+$/.test(head)) return { eager: true, items: all };
  const source = /\sfrom\s+([\p{L}\p{N}_/-]+)/u.exec(rest)?.[1];
  const names = (source ? listContents(a, source) : paths.flatMap(p => listContents(a, p))).map(d => ({
    label: d.name,
    kind: NAMES[d.kind],
    text: d.doc || `Defined in ${d.path}`,
    ...(source || /,\s*$/.test(head) ? {} : { insert: `${d.name} from ${d.path}` }),
  }));
  return { eager: true, items: source || /,\s*$/.test(head) ? names : [...all, ...names] };
}

/** まだ取り込んでいないファイルの定義。選ぶと import の行も足す(bring) */
const collectWaiting = (a: Analysis, kinds: Kind[]) =>
  [...a.modules.values()]
    .filter(m => m.path !== a.file)
    .flatMap(m => listContents(a, m.path))
    .filter(d => kinds.includes(d.kind) && !a.words[d.kind].has(d.name))
    .map(d => ({
      label: d.name,
      kind: NAMES[d.kind],
      params: d.params,
      text: `${d.doc || formatSignature(d.name, d.params)}. Adds: import ${d.path}`,
      bring: d.path,
    }));

const findScaleItems = (index: number): Found =>
  index === 0
    ? { items: ['c', 'd', 'e', 'f', 'g', 'a', 'b'].map(label => ({ label, kind: 'root', text: '' })) }
    : index === 1
      ? { eager: true, items: Object.entries(SCALE_WORDS).map(([label, text]) => ({ label, kind: 'scale', text })) }
      : null;

function findTrackCandidates(
  a: Analysis,
  st: TrackLine,
  f: Spot & { voiced: boolean },
  rest: string,
  tracks: Track[],
  makeTrackItem: (t: Track) => Item,
): Found {
  const pg = a.program;
  const listDefs = (type: 'synth' | 'fx', kind: string): Item[] =>
    [...a.words[type]]
      .filter(([n]) => type !== 'synth' || pg.synths.has(n))
      .map(([label, d]) => ({ label, kind, text: d.doc || formatSignature(label, d.params) }));
  if (f.place === 'head')
    return {
      items: [
        ...listDefs('synth', 'sound'),
        ...collectWaiting(a, ['synth']),
        ...makeWordItems('moving value', SIGNAL_WORDS).map(it => ({ ...it, insert: `${it.label}(¦)` })),
        ...(f.words || f.inside || f.chain
          ? []
          : [{ label: 'in', kind: 'bus', text: 'Take in what other tracks send' }]),
      ],
    };
  if (f.place === 'name') {
    const bus = pg.tracks.get(st.name)?.bus || /^\s*in\s*(\||$)/.test(a.src.slice(st.body, st.end));
    const top = !f.chain;
    /** 同じ名前を自分で音色などに付けていれば、組み込みのほうは前の名前で出す */
    const pickName = (it: Item): Item =>
      findStageWord(a, it.label) === null ? { ...it, label: getStageRoot(it.label) } : it;
    const stages = makeWordItems('transform', STAGE_WORDS)
      .map(pickName)
      .filter(it => (top || !ROUTES.includes(it.label)) && (!bus || ROUTES.includes(it.label)))
      .map(it =>
        CHAIN.includes(it.label)
          ? {
              ...it,
              insert: WRAP[it.label],
            }
          : it.label === 'chop'
            ? { ...it, insert: 'chop 8 ¦' }
            : STAGES[getStageRoot(it.label)].length
              ? appendSpace(it, rest)
              : it,
      );
    const fx = top ? [...listDefs('fx', 'effect'), ...collectWaiting(a, ['fx'])] : [];
    if (bus) return { eager: true, items: [...fx, ...stages] };
    const own = [
      ...new Set(
        [...collectTrackSounds(a, st)].flatMap(n => findMeaning(a, 'synth', n)?.params ?? []).map(p => p.name),
      ),
    ].filter(n => !PARAMS.includes(n));
    const params = [
      ...own.map(label => ({ label, kind: 'argument', text: getEntry(ARG_WORDS, label) ?? '' })),
      ...makeWordItems('parameter', PARAM_WORDS).map(pickName),
    ].map(it => appendSpace(it, rest));
    const sounds = [...listDefs('synth', 'sound'), ...collectWaiting(a, ['synth'])];
    // 音色を選んだ後や ( ) の中では、次に欲しいのはたいてい音色以外
    return {
      eager: true,
      items: f.chain
        ? [...stages, ...params, ...sounds]
        : f.voiced
          ? [...params, ...stages, ...fx, ...sounds]
          : [...sounds, ...params, ...stages, ...fx],
    };
  }
  if (f.inside && !f.value) return findSignalItems(f);
  if (f.stage === 'duck')
    return f.words === 0
      ? { eager: true, items: tracks.filter(t => !t.bus && t.name !== st.name).map(makeTrackItem) }
      : null;
  if (f.stage === 'send' || f.stage === 'to')
    return f.words === 0
      ? { eager: true, items: tracks.filter(t => t.bus && t.name !== st.name).map(makeTrackItem) }
      : findSignalItems(f);
  if (f.stage === 'scale') return findScaleItems(f.words);
  if (f.stage === 'arp')
    return f.words === 0
      ? { eager: true, items: Object.entries(ARP_WORDS).map(([label, text]) => ({ label, kind: 'order', text })) }
      : null;
  const { stage } = f;
  if (!stage || (findStageWord(a, stage) !== null && has(STAGES, getStageRoot(stage)))) return findSignalItems(f);
  const type = pg.params.has(stage) ? null : pg.synths.has(stage) ? 'synth' : pg.fx.has(stage) ? 'fx' : null;
  const args = type
    ? (findMeaning(a, type, stage)?.params ?? [])
        .filter(p => !f.named.includes(p.name))
        .map(p => ({
          label: `${p.name}=`,
          kind: 'argument',
          text: `${getEntry(ARG_WORDS, p.name) ?? 'Argument'}. Defaults to ${p.value}`,
        }))
    : [];
  return { items: [...args, ...(type === 'synth' && !f.named.length ? [] : (findSignalItems(f)?.items ?? []))] };
}
/** ( ) の中に変換を書くものの、書き出し */
const WRAP: Record<string, string> = {
  every: 'every 4 (¦)',
  copy: 'copy 1/8 (¦)',
  off: 'off 1/8 (¦)',
  maybe: 'maybe 0.3 (¦)',
  sides: 'sides (¦)',
  jux: 'jux (¦)',
  toward: 'toward 0.5 (¦)',
};

/** 動く値を書けるのは、パターンを受け取る所だけ */
const findSignalItems = (f: Spot): Found =>
  getEntry(STAGES, getStageRoot(f.stage ?? ''))?.every(k => !k.startsWith('pat'))
    ? null
    : { items: makeWordItems('moving value', SIGNAL_WORDS).map(it => ({ ...it, insert: `${it.label}(¦)` })) };

function findExprCandidates(a: Analysis, st: Place, from: number, rest: string): Found {
  const d = findDefinition(a.src, st);
  if (!d || from < d.body) return null;
  const piped = /\|\s*$/.test(a.src.slice(d.body, from));
  const fx = st.kind === 'fx';
  const open = rest.startsWith('(');
  const makeFnItem = (label: string, kind: string, params: Arguments, text: string): Item => {
    const need = params.slice(piped ? 1 : 0).some(p => p.value === undefined);
    return {
      label,
      kind,
      text: text || formatSignature(label, params),
      insert: open || !params.length || (piped && params.length === 1) ? label : need || !piped ? `${label}(¦)` : label,
    };
  };
  const funcs = [
    ...[...a.words.fn].filter(([n]) => n !== d.name).map(([n, w]) => makeFnItem(n, 'function', w.params, w.doc)),
    ...collectWaiting(a, ['fn']).map(w => ({ ...makeFnItem(w.label, w.kind, w.params, w.text), bring: w.bring })),
    ...PART_NAMES.filter(n => !a.words.fn.has(n) && !(fx && PARTS[n].note)).map(n =>
      makeFnItem(n, 'built-in', getFuncParams(n), FUNC_WORDS[n]),
    ),
  ];
  if (piped)
    return {
      eager: true,
      items: funcs.filter(it => it.bring || (a.words.fn.get(it.label)?.params ?? getFuncParams(it.label)).length),
    };
  const locals: Item[] = [
    ...d.params.map(p => ({ label: p.name, kind: 'argument', text: getEntry(ARG_WORDS, p.name) ?? '' })),
    ...d.binds.filter(b => b.from < from).map(b => ({ label: b.name, kind: 'local value', text: '' })),
  ];
  const taken = new Set(locals.map(l => l.label));
  const ambient = Object.entries(AMBIENT_WORDS)
    .filter(([n]) => !taken.has(n) && (n === 'in' ? fx : !(fx && OUTSIDE_FX.includes(n))))
    .map(([label, text]) => ({ label, kind: 'value', text }));
  return { items: [...locals, ...ambient, ...funcs.filter(it => !taken.has(it.label))] };
}
