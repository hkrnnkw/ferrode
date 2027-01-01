// 入力の候補

import { PART_NAMES, PARTS } from '../dsp/parts.ts';
import { type Analysis, contents } from './analyze.ts';
import { funcParams, signature, soundsAt, trackCard } from './describe.ts';
import { DEFS, PARAMS } from './modules.ts';
import { entry, ROUTES, STAGES } from './parser.ts';
import type { Track } from './program.ts';
import {
  type Place,
  type Spot,
  type TrackLine,
  CHAIN,
  countWords,
  definition,
  isTrack,
  statementAt,
  trackPlace,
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
  const score = (it: Item) => {
    const n = it.label.toLowerCase();
    if (n.startsWith(s)) return 0;
    if (s.length > 1 && n.includes(s)) return 1;
    if (meaning && s.length > 2 && ` ${it.text ?? ''}`.toLowerCase().includes(` ${s}`)) return 2;
    if (meaning && s.length > 1 && /[^\x00-\x7f]/.test(s) && say(it.text ?? '').includes(s)) return 2;
    if (s.length > 2 && [...n].reduce((i, c) => (c === s[i] ? i + 1 : i), 0) === s.length) return 3;
    return -1;
  };
  const found = items.map((it, i): [number, number, Item] => [score(it), i, it]).filter(([k]) => k >= 0);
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
  const st = statementAt(src, pos);
  if (!st) return null;
  const path = st.kind === 'import';
  const before =
    (path ? /[\p{L}\p{N}_/-]*$/u : /[\p{L}_][\p{L}\p{N}_]*$/u).exec(src.slice(Math.max(0, pos - FAR), pos))?.[0] ?? '';
  const from = pos - before.length;
  const to = pos + ((path ? /^[\p{L}\p{N}_/-]*/u : /^[\p{L}\p{N}_]*/u).exec(src.slice(pos))?.[0].length ?? 0);
  if (/[\p{N}.#]$/u.test(src.slice(0, from))) return null; // 数や音名の途中
  const found = candidates(a, st, from, src.slice(to));
  if (!found) return null;
  const items = match(found.items, before, st.kind !== 'start', say).map(({ insert = '', ...it }) => {
    const text = insert || it.label;
    const cut = text.indexOf('¦');
    return { ...it, insert: text.replace('¦', ''), caret: cut < 0 ? text.length : cut };
  });
  return items.length ? { from, to, items, eager: !!found.eager } : null;
}

const word = (kind: string, table: Record<string, Entry>): Item[] =>
  Object.entries(table).map(([label, [, text]]) => ({ label, kind, text }));
const withSpace = (it: Item, rest: string): Item => (/^[ \t]/.test(rest) ? it : { ...it, insert: `${it.label} ¦` });

function candidates(a: Analysis, st: Place, from: number, rest: string): Found {
  const { src } = a;
  const tracks = [...a.program.tracks.values()];
  const trackItem = (t: Track): Item => ({
    label: t.name,
    kind: t.bus ? 'bus' : 'track',
    text: trackCard(a, t.name)?.example ?? '',
  });
  if (st.kind === 'start') {
    if (from !== (st.word ? st.from : from) || src.lastIndexOf('\n', from - 1) + 1 !== from) return null;
    return {
      items: [
        ...(a.file ? [] : word('setting', SETTING_WORDS)),
        ...word('statement', KEYWORDS).filter(it => !a.file || isKind(it.label) || it.label === 'import'),
      ].map(it => withSpace(it, rest)),
    };
  }
  if (isTrack(st)) {
    if (from < st.body) return null;
    const voiced = [...src.slice(st.body, from).matchAll(/[\p{L}_][\p{L}\p{N}_]*/gu)].some(m =>
      a.program.synths.has(m[0]),
    );
    return trackCandidates(a, st, { ...trackPlace(src, st.body, from), voiced }, rest, tracks, trackItem);
  }
  if (isKind(st.kind)) return exprCandidates(a, st, from, rest);
  const head = src.slice(st.from, from);
  if (st.kind === 'import') return importItems(a, head, rest);
  if (st.kind === 'scale') return scaleItems(countWords(head) - 1);
  if (st.kind === 'scene' && head.includes('='))
    return {
      eager: false,
      items: [{ label: 'all', kind: 'scene', text: 'Every track' }, ...tracks.filter(t => !t.bus).map(trackItem)],
    };
  if (st.kind === 'song')
    return {
      eager: true,
      items: [...a.program.scenes].map(([label, s]) => ({ label, kind: 'scene', text: [...s].join(' ') })),
    };
  return null;
}

/** import の後は、ファイルとフォルダ。from の左では、右のファイルが定義している名前 */
function importItems(a: Analysis, head: string, rest: string): Found {
  const paths = [...a.files.keys()].filter(p => p !== a.file);
  const folders = [...new Set(paths.filter(p => p.includes('/')).map(p => p.slice(0, p.lastIndexOf('/'))))].filter(
    p => !paths.includes(p),
  );
  const file = (path: string): Item => ({
    label: path,
    kind: a.files.has(path) ? 'file' : 'folder',
    text: `Defines: ${contents(a, path)
      .map(d => d.name)
      .join(' ')}`,
  });
  const all = [...paths.sort(), ...folders.sort()].map(file);
  if (/\sfrom\s+$/.test(head)) return { eager: true, items: all };
  const source = /\sfrom\s+([\p{L}\p{N}_/-]+)/u.exec(rest)?.[1];
  const names = (source ? contents(a, source) : paths.flatMap(p => contents(a, p))).map(d => ({
    label: d.name,
    kind: NAMES[d.kind],
    text: d.doc || `Defined in ${d.path}`,
    ...(source || /,\s*$/.test(head) ? {} : { insert: `${d.name} from ${d.path}` }),
  }));
  return { eager: true, items: source || /,\s*$/.test(head) ? names : [...all, ...names] };
}

/** まだ取り込んでいないファイルの定義。選ぶと import の行も足す(bring) */
const waiting = (a: Analysis, kinds: Kind[]) =>
  [...a.modules.values()]
    .filter(m => m.path !== a.file)
    .flatMap(m => contents(a, m.path))
    .filter(d => kinds.includes(d.kind) && !a.words[d.kind].has(d.name))
    .map(d => ({
      label: d.name,
      kind: NAMES[d.kind],
      params: d.params,
      text: `${d.doc || signature(d.name, d.params)}. Adds: import ${d.path}`,
      bring: d.path,
    }));

const scaleItems = (index: number): Found =>
  index === 0
    ? { items: ['c', 'd', 'e', 'f', 'g', 'a', 'b'].map(label => ({ label, kind: 'root', text: '' })) }
    : index === 1
      ? { eager: true, items: Object.entries(SCALE_WORDS).map(([label, text]) => ({ label, kind: 'scale', text })) }
      : null;

function trackCandidates(
  a: Analysis,
  st: TrackLine,
  f: Spot & { voiced: boolean },
  rest: string,
  tracks: Track[],
  trackItem: (t: Track) => Item,
): Found {
  const pg = a.program;
  const defs = (type: 'synth' | 'fx', kind: string): Item[] =>
    [...a.words[type]]
      .filter(([n]) => type !== 'synth' || pg.synths.has(n))
      .map(([label, d]) => ({ label, kind, text: d.doc || signature(label, d.params) }));
  if (f.place === 'head')
    return {
      items: [
        ...defs('synth', 'sound'),
        ...waiting(a, ['synth']),
        ...word('moving value', SIGNAL_WORDS).map(it => ({ ...it, insert: `${it.label}(¦)` })),
        ...(f.words || f.inside || f.chain
          ? []
          : [{ label: 'in', kind: 'bus', text: 'Take in what other tracks send' }]),
      ],
    };
  if (f.place === 'name') {
    const bus = pg.tracks.get(st.name)?.bus || /^\s*in\s*(\||$)/.test(a.src.slice(st.body, st.end));
    const top = !f.chain;
    const stages = word('transform', STAGE_WORDS)
      .filter(it => (top || !ROUTES.includes(it.label)) && (!bus || ROUTES.includes(it.label)))
      .map(it =>
        CHAIN.includes(it.label)
          ? {
              ...it,
              insert: WRAP[it.label],
            }
          : it.label === 'chop'
            ? { ...it, insert: 'chop 8 ¦' }
            : STAGES[it.label].length
              ? withSpace(it, rest)
              : it,
      );
    const fx = top ? [...defs('fx', 'effect'), ...waiting(a, ['fx'])] : [];
    if (bus) return { eager: true, items: [...fx, ...stages] };
    const own = [
      ...new Set([...soundsAt(a, st)].flatMap(n => a.words.synth.get(n)?.params ?? []).map(p => p.name)),
    ].filter(n => !PARAMS.includes(n));
    const params = [
      ...own.map(label => ({ label, kind: 'argument', text: entry(ARG_WORDS, label) ?? '' })),
      ...word('parameter', PARAM_WORDS),
    ].map(it => withSpace(it, rest));
    const sounds = [...defs('synth', 'sound'), ...waiting(a, ['synth'])];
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
  if (f.inside && !f.value) return signalItems(f);
  if (f.stage === 'duck')
    return f.words === 0
      ? { eager: true, items: tracks.filter(t => !t.bus && t.name !== st.name).map(trackItem) }
      : null;
  if (f.stage === 'send' || f.stage === 'to')
    return f.words === 0
      ? { eager: true, items: tracks.filter(t => t.bus && t.name !== st.name).map(trackItem) }
      : signalItems(f);
  if (f.stage === 'scale') return scaleItems(f.words);
  if (f.stage === 'arp')
    return f.words === 0
      ? { eager: true, items: Object.entries(ARP_WORDS).map(([label, text]) => ({ label, kind: 'order', text })) }
      : null;
  const { stage } = f;
  if (!stage || has(STAGES, stage)) return signalItems(f);
  const type = pg.params.has(stage) ? null : pg.synths.has(stage) ? 'synth' : pg.fx.has(stage) ? 'fx' : null;
  const args = type
    ? (a.words[type].get(stage)?.params ?? [])
        .filter(p => !f.named.includes(p.name))
        .map(p => ({
          label: `${p.name}=`,
          kind: 'argument',
          text: `${entry(ARG_WORDS, p.name) ?? 'Argument'}. Defaults to ${p.value}`,
        }))
    : [];
  return { items: [...args, ...(type === 'synth' && !f.named.length ? [] : (signalItems(f)?.items ?? []))] };
}
/** ( ) の中に変換を書くものの、書き出し */
const WRAP: Record<string, string> = {
  every: 'every 4 (¦)',
  off: 'off 1/8 (¦)',
  maybe: 'maybe 0.3 (¦)',
  jux: 'jux (¦)',
  toward: 'toward 0.5 (¦)',
};

/** 動く値を書けるのは、パターンを受け取る所だけ */
const signalItems = (f: Spot): Found =>
  entry(STAGES, f.stage ?? '')?.every(k => !k.startsWith('pat'))
    ? null
    : { items: word('moving value', SIGNAL_WORDS).map(it => ({ ...it, insert: `${it.label}(¦)` })) };

function exprCandidates(a: Analysis, st: Place, from: number, rest: string): Found {
  const d = definition(a.src, st);
  if (!d || from < d.body) return null;
  const piped = /\|\s*$/.test(a.src.slice(d.body, from));
  const fx = st.kind === 'fx';
  const open = rest.startsWith('(');
  const fn = (label: string, kind: string, params: Arguments, text: string): Item => {
    const need = params.slice(piped ? 1 : 0).some(p => p.value === undefined);
    return {
      label,
      kind,
      text: text || signature(label, params),
      insert: open || !params.length || (piped && params.length === 1) ? label : need || !piped ? `${label}(¦)` : label,
    };
  };
  const funcs = [
    ...[...a.words.fn].filter(([n]) => n !== d.name).map(([n, w]) => fn(n, 'function', w.params, w.doc)),
    ...waiting(a, ['fn']).map(w => ({ ...fn(w.label, w.kind, w.params, w.text), bring: w.bring })),
    ...PART_NAMES.filter(n => !a.words.fn.has(n) && !(fx && PARTS[n].note)).map(n =>
      fn(n, 'built-in', funcParams(n), FUNC_WORDS[n]),
    ),
  ];
  if (piped)
    return {
      eager: true,
      items: funcs.filter(it => it.bring || (a.words.fn.get(it.label)?.params ?? funcParams(it.label)).length),
    };
  const locals: Item[] = [
    ...d.params.map(p => ({ label: p.name, kind: 'argument', text: entry(ARG_WORDS, p.name) ?? '' })),
    ...d.binds.filter(b => b.from < from).map(b => ({ label: b.name, kind: 'local value', text: '' })),
  ];
  const taken = new Set(locals.map(l => l.label));
  const ambient = Object.entries(AMBIENT_WORDS)
    .filter(([n]) => !taken.has(n) && (n === 'in' ? fx : !(fx && OUTSIDE_FX.includes(n))))
    .map(([label, text]) => ({ label, kind: 'value', text }));
  return { items: [...locals, ...ambient, ...funcs.filter(it => !taken.has(it.label))] };
}
