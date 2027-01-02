// 言葉の説明の札と、その言葉が書かれている所

import { type PartName, PARTS } from '../dsp/parts.ts';
import { type Analysis, type Meaning, listContents, STANDARD } from './analyze.ts';
import { collectSounds, usesPitch } from './lint.ts';
import { DEFS, findFiles } from './modules.ts';
import { findPart, getNewName, getOldArgs, getStageRoot } from './names.ts';
import { getEntry, convertNoteToMidi } from './parser.ts';
import {
  type Definition,
  type Line,
  type Place,
  type Token,
  type TrackLine,
  countWords,
  findDefinition,
  EXPR_TOKEN,
  isTrack,
  PATH_TOKEN,
  findStatement,
  findToken,
  TRACK_TOKEN,
  findTrackPlace,
} from './place.ts';
import { convertDegreeToMidi, parseScale, SCALES } from './scales.ts';
import { type Kind, type Stage, type Word, filterByType } from './syntax.ts';
import {
  type Entry,
  AMBIENT_WORDS,
  ARG_WORDS,
  ARP_WORDS,
  FUNC_WORDS,
  KEYWORDS,
  MARKS,
  PARAM_WORDS,
  SCALE_WORDS,
  SETTING_WORDS,
  SIGNAL_WORDS,
  STAGE_WORDS,
} from './words.ts';

/** 言葉の説明の札 */
export interface Card {
  kind: string;
  title: string;
  text: string;
  args?: { name: string; value: number | undefined; text: string }[];
  example?: string;
  note?: string;
  /** いま書いている引数の名前 */
  at?: string;
}
/** 札と、その言葉の範囲 */
export type Described = Card & { from: number; to: number };
type Params = readonly { name: string; value?: string | number | undefined }[];

const has = Object.hasOwn;
const isKind = (s: string | undefined): s is Kind => DEFS.some(k => k === s);
const findTrackSt = (a: Analysis, name: string) => filterByType(a.statements, 'track').find(s => s.name === name);

const NOTES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const formatNoteName = (midi: number) =>
  `${NOTES[((Math.round(midi) % 12) + 12) % 12]}${Math.floor(Math.round(midi) / 12) - 1}`;
const formatHz = (midi: number) => `${(440 * 2 ** ((midi - 69) / 12)).toFixed(1)} Hz`;
export const formatSignature = (name: string, params: Params): string =>
  params.length
    ? `${name}(${params.map(p => (p.value === undefined ? p.name : `${p.name}=${p.value}`)).join(', ')})`
    : name;
/** 組み込みの関数の引数 */
export const getFuncParams = (name: string): { name: string; value: number | undefined }[] =>
  listParams(findPart(name));
const listParams = (part: PartName | null) =>
  part ? PARTS[part].params.map(([n, value]: readonly [string, number?]) => ({ name: n, value })) : [];

/** 変換かパラメータの、辞書での名前。同じ名前を自分で音色などに付けていれば null */
export const findStageWord = ({ program: pg }: Analysis, name: string): string | null =>
  name !== getStageRoot(name) && (pg.params.has(name) || pg.synths.has(name) || pg.fx.has(name))
    ? null
    : getNewName('stage', name);
/** 定義を引く。標準のものは、前の名前でも引ける */
export const findMeaning = (a: Analysis, type: Kind, name: string): Meaning | undefined => {
  const own = a.words[type].get(name);
  return own || type === 'fn' ? own : STANDARD[type].get(getNewName(type, name));
};
const noteOld = (old: string, now: string) => (old === now ? '' : `${old} is the old name of ${now}`);
/** 引数の、いまの名前 */
const findArgName = (d: Meaning, owner: string, name: string): string =>
  getEntry({ ...getOldArgs(owner, !d.line) }, name) ?? name;

const makeCard = (kind: string, [title, text, example]: Entry): Card => ({ kind, title, text, example });
/** 音色・fx・部品 */
function makeDefCard(a: Analysis, type: Kind, name: string): Card | null {
  const d = findMeaning(a, type, name);
  if (!d) return null;
  const now = d.line || type === 'fn' ? name : getNewName(type, name);
  const kind = { synth: 'sound', fx: 'effect', fn: 'function' }[type];
  const args =
    type === 'fn' ? [] : d.params.map(p => ({ name: p.name, value: p.value, text: getEntry(ARG_WORDS, p.name) ?? '' }));
  const where = d.file && d.file !== a.file ? `Defined in ${d.file}, line ${d.line}` : `Defined on line ${d.line}`;
  return {
    kind,
    title: formatSignature(now, d.params),
    text: d.doc || (d.line ? `${where}. Write a # comment right above it and it shows up here` : ''),
    args,
    note: d.doc && d.line ? where : noteOld(name, now),
  };
}
function makeArgCard(a: Analysis, type: Kind, owner: string, name: string): Card | null {
  const now = type === 'fn' ? owner : getNewName(type, owner);
  const d = findMeaning(a, type, owner);
  const arg = d && findArgName(d, now, name);
  const p = d?.params.find(q => q.name === arg);
  return p
    ? {
        kind: `argument of ${owner}`,
        title: `${p.name}=${p.value}`,
        note: noteOld(name, p.name),
        text: `${getEntry(ARG_WORDS, p.name) ?? 'Used inside the expression'}. Defaults to ${p.value}`,
      }
    : null;
}
export function makeTrackCard(a: Analysis, name: string): Card | null {
  const st = findTrackSt(a, name);
  const t = a.program.tracks.get(name);
  if (!t) return null;
  const line = st ? a.src.slice(st.from, st.to).split('\n')[0].trim() : '';
  const state = t.mute
    ? 'Muted. Remove the - at the start to hear it'
    : t.solo
      ? 'Soloed. Remove the ! at the start to hear the others'
      : t.bus
        ? 'Takes in what other tracks send and puts fx on it'
        : '';
  return {
    kind: t.bus ? 'bus' : 'track',
    title: name,
    text: state,
    example: line.length > 64 ? `${line.slice(0, 63)}…` : line,
  };
}
/** 「| 名前」の説明。compile と同じ順で名前を探す */
function makeStageCard(a: Analysis, name: string, sounds: Iterable<string> = []): Card | null {
  const word = findStageWord(a, name);
  if (word !== null) {
    const note = noteOld(name, word);
    if (has(STAGE_WORDS, word)) return { ...makeCard('transform', STAGE_WORDS[word]), note };
    if (has(PARAM_WORDS, word)) return { ...makeCard('parameter', PARAM_WORDS[word]), note };
  }
  if (a.program.params.has(name)) {
    const owner = [...sounds].find(s => makeArgCard(a, 'synth', s, name));
    if (owner) return makeArgCard(a, 'synth', owner, name);
    const who = [...a.words.synth].filter(([, d]) => d.params.some(p => p.name === name)).map(([n]) => n);
    return {
      kind: 'sound argument',
      title: `${name} value`,
      text: getEntry(ARG_WORDS, name) ?? '',
      note: `Sounds that have it: ${who.join(' ')}`,
    };
  }
  return makeDefCard(a, 'synth', name) ?? makeDefCard(a, 'fx', name);
}

/** この行が鳴らす音色。書きかけで読めない行は、文字から見当を付ける */
export function collectTrackSounds(a: Analysis, st: TrackLine): Set<string> {
  const t = findTrackSt(a, st.name);
  if (t) return collectSounds(t, a.program);
  const findKnown = (re: RegExp) =>
    [...a.src.slice(st.body, st.end).matchAll(re)].map(m => m[1]).filter(n => a.program.synths.has(n));
  const staged = findKnown(/\|\s*([\p{L}_][\p{L}\p{N}_]*)/gu);
  return new Set(staged.length ? staged.slice(-1) : findKnown(/([\p{L}_][\p{L}\p{N}_]*)/gu));
}

/** 変換 scale の音階。誤りは別に知らせているので、読めなければ undefined */
function findScale({ args }: Stage) {
  try {
    return parseScale(args[0] as Word, args[1] as Word | undefined);
  } catch {
    return undefined;
  }
}
/** 並びの中の数字が、どの高さになるか */
function makeDegreeCard(a: Analysis, st: TrackLine, text: string): Card {
  const t = findTrackSt(a, st.name);
  const sounds = collectTrackSounds(a, st);
  const defs = [...sounds].flatMap(n => a.program.synths.get(n) ?? []);
  if (defs.length && !defs.some(usesPitch))
    return {
      kind: 'pattern',
      title: text,
      text: `One hit. ${[...sounds].join(', ')} ignores pitch, so every number sounds the same`,
    };
  const own = t?.stages.findLast(s => s.name === 'scale');
  const scale = (own && findScale(own)) ?? a.program.scale;
  const v = Number(text);
  const midi = convertDegreeToMidi(v, scale);
  const moved = t?.stages.some(s => ['add', 'oct', 'semi', 'chord'].includes(s.name));
  return {
    kind: 'scale degree',
    title: `${text} → ${formatNoteName(midi)}`,
    text: `Degree ${v} of the ${scale.name} scale, counting from the root at 0`,
    note: moved ? 'Transforms later in the line move the actual pitch' : formatHz(midi),
  };
}

/** pos の文字が何を意味するか */
export function describe(a: Analysis, pos: number): Described | null {
  const { src } = a;
  const st = findStatement(src, pos);
  if (!st) return null;
  if (st.word === 'import') return describeImport(a, st, pos);
  const expr = isKind(st.word);
  const tk = findToken(src, st.from, st.end, pos, expr ? EXPR_TOKEN : TRACK_TOKEN);
  if (!tk) return null;
  const c = isTrack(st)
    ? describeTrack(a, st, tk)
    : isKind(st.word)
      ? describeExpr(a, { ...st, word: st.word }, tk)
      : describeLine(a, st, tk);
  return c ? { from: tk.from, to: tk.to, ...c } : null;
}

/** import の行。ファイルの上では、その中身を見せる */
function describeImport(a: Analysis, st: Place, pos: number): Described | null {
  const tk = findToken(a.src, st.from, st.end, pos, PATH_TOKEN);
  if (!tk) return null;
  const c =
    tk.from === st.from || (tk.text === 'from' && /\s\S/.test(a.src.slice(tk.to, st.end)))
      ? makeCard('statement', KEYWORDS.import)
      : filterByType(a.statements, 'import')
            .find(s => s.from === st.from)
            ?.names?.some(n => n.from === tk.from)
        ? (DEFS.map(k => makeDefCard(a, k, tk.text)).find(c => c !== null) ?? null)
        : makeFileCard(a, tk.text);
  return c ? { from: tk.from, to: tk.to, ...c } : null;
}
function makeFileCard(a: Analysis, path: string): Card | null {
  const at = findFiles(a.files, path);
  const list = listContents(a, path);
  if (!at.length) return null;
  return {
    kind: a.files.has(path) ? 'file' : 'folder',
    title: path,
    text: list.length ? `Defines: ${list.map(d => d.name).join(' ')}` : 'Nothing is defined here yet',
    note: 'Ctrl+click to open it',
  };
}

function describeTrack(a: Analysis, st: TrackLine, tk: Token): Card | null {
  const { src } = a;
  if (tk.from < st.body) {
    if (tk.text === '-') return { kind: 'symbol', title: '-', text: 'Mute this track' };
    if (tk.text === '!') return { kind: 'symbol', title: '!', text: 'Play only this track (solo)' };
    return makeTrackCard(a, st.name);
  }
  if (tk.text === '_') tk.type = 'mark';
  const f = findTrackPlace(src, st.body, tk.from);
  if (tk.type === 'mark' || (f.place === 'head' && (tk.type === 'grid' || /^[xX]$/.test(tk.text))))
    return makeMarkCard(tk);
  if (f.place === 'name') return makeStageCard(a, tk.text, collectTrackSounds(a, st));
  const stage = f.stage ?? '';
  const type = findMeaning(a, 'synth', stage) ? 'synth' : 'fx';
  if (tk.type === 'name' && f.place === 'arg' && src[tk.to] === '=') return makeArgCard(a, type, stage, tk.text);
  const signal = getNewName('signal', tk.text);
  if (has(SIGNAL_WORDS, signal) && !a.program.synths.has(tk.text))
    return { ...makeCard('moving value', SIGNAL_WORDS[signal]), note: noteOld(tk.text, signal) };
  if (f.place === 'head') {
    if (tk.type === 'note') {
      const [, letter, mark, octave] = /(.)([#b]?)(-?\d)/.exec(tk.text) ?? [];
      const midi = convertNoteToMidi(letter, mark, octave);
      return { kind: 'note', title: tk.text, text: formatHz(midi), note: 'Plays at this pitch whatever the scale' };
    }
    if (tk.type === 'num')
      return /[*/@!?(]/.test(src[tk.from - 1])
        ? makeMarkCard({ ...tk, text: src[tk.from - 1] })
        : makeDegreeCard(a, st, tk.text);
    if (tk.text === 'in') return { kind: 'bus', title: 'in', text: 'Sound sent from other tracks' };
    return makeDefCard(a, 'synth', tk.text);
  }
  if (tk.type === 'grid' || /^[xX]$/.test(tk.text)) return makeMarkCard(tk);
  if (tk.type === 'name') {
    if (['duck', 'send', 'to'].includes(stage)) return makeTrackCard(a, tk.text);
    if (f.stage === 'scale') return makeScaleCard(tk.text, f.words);
    if (f.stage === 'arp')
      return has(ARP_WORDS, tk.text) ? { kind: 'arp order', title: tk.text, text: ARP_WORDS[tk.text] } : null;
    return null;
  }
  if (f.value && src.slice(0, tk.from).trimEnd().endsWith('=')) return makeArgCard(a, type, stage, f.value);
  return makeStageCard(a, stage, collectTrackSounds(a, st)); // 値の上では、何の値かを見せる
}

const OPENING: Record<string, string> = { ']': '[', '>': '<', '}': '{', ')': '(' };
const PAIRED: Record<string, string> = { '[': '[ ]', '<': '< >', '{': '{ }', '(': '( )' };
function makeMarkCard(tk: Token): Card | null {
  const key = tk.type === 'grid' || /^[xX]$/.test(tk.text) ? 'x' : (OPENING[tk.text] ?? tk.text);
  if (tk.text === '..') return { kind: 'symbol', title: '0..7', text: 'The numbers from 0 up to 7' };
  const m = MARKS.find(([k]) => k === key);
  if (!m) return null;
  return {
    kind: key === 'x' ? 'rhythm' : 'symbol',
    title: key === 'x' ? tk.text : (PAIRED[key] ?? key),
    text: m[1],
    example: m[2],
  };
}
const makeScaleCard = (name: string, index: number): Card | null =>
  index === 0 ? { kind: 'root', title: name, text: 'Degree 0 of the scale' } : makeModeCard(getNewName('scale', name));
const makeModeCard = (name: string): Card | null =>
  has(SCALE_WORDS, name)
    ? { kind: 'scale', title: name, text: SCALE_WORDS[name], note: `In semitones: ${SCALES[name].join(' ')}` }
    : null;

/** 設定・scene・song の行 */
function describeLine(a: Analysis, st: Line, tk: Token): Card | null {
  if (tk.from === st.from)
    return has(SETTING_WORDS, tk.text)
      ? makeCard('setting', SETTING_WORDS[tk.text])
      : has(KEYWORDS, tk.text)
        ? makeCard('statement', KEYWORDS[tk.text])
        : null;
  if (st.word === 'scale') return makeScaleCard(tk.text, countWords(a.src.slice(st.from, tk.from)) - 1);
  if (has(SETTING_WORDS, st.word)) return makeCard('setting', SETTING_WORDS[st.word]);
  if (tk.type === 'mark' && tk.text !== '-') return st.word === 'song' ? makeMarkCard(tk) : null;
  if (tk.text === '-') return { kind: 'symbol', title: '-', text: 'Leave this one out of the scene' };
  if (st.word === 'scene')
    return tk.text === 'all'
      ? { kind: 'scene', title: 'all', text: 'Every track' }
      : (makeTrackCard(a, tk.text) ?? makeCard('statement', KEYWORDS.scene));
  if (st.word === 'song') {
    const s = a.program.scenes.get(tk.text);
    return s
      ? { kind: 'scene', title: tk.text, text: s.size ? `Plays: ${[...s].join(' ')}` : 'Nothing plays' }
      : makeCard('statement', KEYWORDS.song);
  }
  return null;
}

/** synth・fn・fx の式 */
function describeExpr(a: Analysis, st: Place & { word: Kind }, tk: Token): Card | null {
  if (tk.from === st.from) return makeCard('statement', KEYWORDS[tk.text]);
  const d = findDefinition(a.src, st);
  if (!d) return null;
  if (tk.from < d.body) {
    if (tk.text === d.name) return makeDefCard(a, st.word, d.name);
    const p = d.params.find(q => q.name === tk.text);
    return p ? makeLocalCard(st.word, p) : null;
  }
  if (tk.type === 'num') return makeCallCard(a, d, tk.from);
  if (tk.type === 'mark')
    return tk.text === '|'
      ? { kind: 'symbol', title: '|', text: 'a | f(b) is the same as f(a, b)' }
      : tk.text === ';'
        ? { kind: 'symbol', title: ';', text: 'Ends a named value. The expression goes on after it' }
        : null;
  const p = d.params.find(q => q.name === tk.text);
  if (p) return makeLocalCard(st.word, p);
  if (d.binds.some(b => b.name === tk.text))
    return { kind: 'local value', title: tk.text, text: 'Named inside this definition' };
  if (has(AMBIENT_WORDS, tk.text)) return { kind: 'value', title: tk.text, text: AMBIENT_WORDS[tk.text] };
  return makeFuncCard(a, tk.text);
}
const makeLocalCard = (type: Kind, p: Params[number]): Card => ({
  kind: 'argument',
  title: p.value === undefined ? p.name : `${p.name}=${p.value}`,
  text:
    getEntry(ARG_WORDS, p.name) ?? (type === 'fn' ? 'Passed in to this function' : 'Can be changed where it is used'),
});
function makeFuncCard(a: Analysis, name: string): Card | null {
  if (a.words.fn.has(name)) return makeDefCard(a, 'fn', name);
  const part = findPart(name);
  return (
    part && {
      kind: 'built-in',
      title: formatSignature(part, getFuncParams(part)),
      text: FUNC_WORDS[part],
      note: noteOld(name, part),
    }
  );
}

/** 式の数字が、どの関数の何番目の引数か */
function makeCallCard(a: Analysis, d: Definition, pos: number): Card | null {
  /** 閉じていない括弧の位置と、そのすぐ中の区切り */
  const open: { at: number; marks: string[] }[] = [];
  for (let i = d.body; i < pos; i++) {
    const c = a.src[i];
    if (c === '(') open.push({ at: i, marks: [] });
    else if (c === ')') open.pop();
    else if (c === ',' || c === ';') open.at(-1)?.marks.push(c);
  }
  const named = open.map(o => /(\|\s*)?([\p{L}_][\p{L}\p{N}_]*)$/u.exec(a.src.slice(d.body, o.at)));
  const k = named.findLastIndex(m => m); // ただの括弧なら、その外側を見る
  const call = named[k];
  const marks = open.slice(k).flatMap(o => o.marks);
  if (!call || marks.includes(';')) return null;
  const [, pipe, name] = call;
  const card = makeFuncCard(a, name);
  const params = a.words.fn.get(name)?.params ?? getFuncParams(name);
  return card && { ...card, at: params[marks.length + (pipe ? 1 : 0)]?.name };
}

/** pos の言葉が書かれている所。{ file, from, to } か null。file が null なら main */
export function findOrigin(a: Analysis, pos: number): { file: string | null; from: number; to: number } | null {
  const st = findStatement(a.src, pos);
  if (!st) return null;
  const tk = findToken(
    a.src,
    st.from,
    st.end,
    pos,
    st.word === 'import' ? PATH_TOKEN : isKind(st.word) ? EXPR_TOKEN : TRACK_TOKEN,
  );
  if (!tk) return null;
  if (st.word === 'import' && tk.from !== st.from) {
    const p = findFiles(a.files, tk.text)[0];
    if (p) return { file: p, from: 0, to: 0 };
  }
  if (isTrack(st) && tk.from < st.body) return null;
  const order: Kind[] = isKind(st.word) ? ['fn'] : ['synth', 'fx', 'fn'];
  const d = order.map(k => a.words[k].get(tk.text)).find(x => x?.line);
  if (d && (tk.type === 'name' || st.word === 'import')) return { file: d.file, from: d.from, to: d.to };
  const t = isKind(st.word) ? undefined : findTrackSt(a, tk.text);
  return t ? { file: null, from: t.nameFrom, to: t.nameFrom + t.name.length } : null;
}
