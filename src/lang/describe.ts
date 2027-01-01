// 言葉の説明の札と、その言葉が書かれている所

import { isPart, PARTS } from '../dsp/parts.ts';
import { type Analysis, contents } from './analyze.ts';
import { soundsOf, usesPitch } from './lint.ts';
import { DEFS, filesAt } from './modules.ts';
import { entry, noteToMidi } from './parser.ts';
import {
  type Definition,
  type Line,
  type Place,
  type Token,
  type TrackLine,
  countWords,
  definition,
  EXPR_TOKEN,
  isTrack,
  PATH_TOKEN,
  statementAt,
  tokenAt,
  TRACK_TOKEN,
  trackPlace,
} from './place.ts';
import { degreeToMidi, parseScale, SCALES } from './scales.ts';
import { type Kind, type Stage, type Word, ofType } from './syntax.ts';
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
const trackSt = (a: Analysis, name: string) => ofType(a.statements, 'track').find(s => s.name === name);

const NOTES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const noteName = (midi: number) =>
  `${NOTES[((Math.round(midi) % 12) + 12) % 12]}${Math.floor(Math.round(midi) / 12) - 1}`;
const hz = (midi: number) => `${(440 * 2 ** ((midi - 69) / 12)).toFixed(1)} Hz`;
export const signature = (name: string, params: Params): string =>
  params.length
    ? `${name}(${params.map(p => (p.value === undefined ? p.name : `${p.name}=${p.value}`)).join(', ')})`
    : name;
/** 組み込みの関数の引数 */
export const funcParams = (name: string): { name: string; value: number | undefined }[] =>
  isPart(name) ? PARTS[name].params.map(([n, value]) => ({ name: n, value })) : [];

const card = (kind: string, [title, text, example]: Entry): Card => ({ kind, title, text, example });
/** 音色・fx・部品 */
function defCard(a: Analysis, type: Kind, name: string): Card | null {
  const d = a.words[type].get(name);
  if (!d) return null;
  const kind = { synth: 'sound', fx: 'effect', fn: 'function' }[type];
  const args =
    type === 'fn' ? [] : d.params.map(p => ({ name: p.name, value: p.value, text: entry(ARG_WORDS, p.name) ?? '' }));
  const where = d.file && d.file !== a.file ? `Defined in ${d.file}, line ${d.line}` : `Defined on line ${d.line}`;
  return {
    kind,
    title: signature(name, d.params),
    text: d.doc || (d.line ? `${where}. Write a # comment right above it and it shows up here` : ''),
    args,
    note: d.doc && d.line ? where : '',
  };
}
function argCard(a: Analysis, type: Kind, owner: string, name: string): Card | null {
  const p = a.words[type].get(owner)?.params.find(q => q.name === name);
  return p
    ? {
        kind: `argument of ${owner}`,
        title: `${name}=${p.value}`,
        text: `${entry(ARG_WORDS, name) ?? 'Used inside the expression'}. Defaults to ${p.value}`,
      }
    : null;
}
export function trackCard(a: Analysis, name: string): Card | null {
  const st = trackSt(a, name);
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
function stageCard(a: Analysis, name: string, sounds: Iterable<string> = []): Card | null {
  if (has(STAGE_WORDS, name)) return card('transform', STAGE_WORDS[name]);
  if (has(PARAM_WORDS, name)) return card('parameter', PARAM_WORDS[name]);
  if (a.program.params.has(name)) {
    const owner = [...sounds].find(s => a.words.synth.get(s)?.params.some(p => p.name === name));
    if (owner) return argCard(a, 'synth', owner, name);
    const who = [...a.words.synth].filter(([, d]) => d.params.some(p => p.name === name)).map(([n]) => n);
    return {
      kind: 'sound argument',
      title: `${name} value`,
      text: entry(ARG_WORDS, name) ?? '',
      note: `Sounds that have it: ${who.join(' ')}`,
    };
  }
  return defCard(a, 'synth', name) ?? defCard(a, 'fx', name);
}

/** この行が鳴らす音色。書きかけで読めない行は、文字から見当を付ける */
export function soundsAt(a: Analysis, st: TrackLine): Set<string> {
  const t = trackSt(a, st.name);
  if (t) return soundsOf(t, a.program);
  const known = (re: RegExp) =>
    [...a.src.slice(st.body, st.end).matchAll(re)].map(m => m[1]).filter(n => a.program.synths.has(n));
  const staged = known(/\|\s*([\p{L}_][\p{L}\p{N}_]*)/gu);
  return new Set(staged.length ? staged.slice(-1) : known(/([\p{L}_][\p{L}\p{N}_]*)/gu));
}

/** 変換 scale の音階。誤りは別に知らせているので、読めなければ undefined */
function scaleOf({ args }: Stage) {
  try {
    return parseScale(args[0] as Word, args[1] as Word | undefined);
  } catch {
    return undefined;
  }
}
/** 並びの中の数字が、どの高さになるか */
function degreeCard(a: Analysis, st: TrackLine, text: string): Card {
  const t = trackSt(a, st.name);
  const sounds = soundsAt(a, st);
  const defs = [...sounds].flatMap(n => a.program.synths.get(n) ?? []);
  if (defs.length && !defs.some(usesPitch))
    return {
      kind: 'pattern',
      title: text,
      text: `One hit. ${[...sounds].join(', ')} ignores pitch, so every number sounds the same`,
    };
  const own = t?.stages.findLast(s => s.name === 'scale');
  const scale = (own && scaleOf(own)) ?? a.program.scale;
  const v = Number(text);
  const midi = degreeToMidi(v, scale);
  const moved = t?.stages.some(s => ['add', 'oct', 'semi', 'chord'].includes(s.name));
  return {
    kind: 'scale degree',
    title: `${text} → ${noteName(midi)}`,
    text: `Degree ${v} of the ${scale.name} scale, counting from the root at 0`,
    note: moved ? 'Transforms later in the line move the actual pitch' : hz(midi),
  };
}

/** pos の文字が何を意味するか */
export function describe(a: Analysis, pos: number): Described | null {
  const { src } = a;
  const st = statementAt(src, pos);
  if (!st) return null;
  if (st.word === 'import') return describeImport(a, st, pos);
  const expr = isKind(st.word);
  const tk = tokenAt(src, st.from, st.end, pos, expr ? EXPR_TOKEN : TRACK_TOKEN);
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
  const tk = tokenAt(a.src, st.from, st.end, pos, PATH_TOKEN);
  if (!tk) return null;
  const c =
    tk.from === st.from || (tk.text === 'from' && /\s\S/.test(a.src.slice(tk.to, st.end)))
      ? card('statement', KEYWORDS.import)
      : ofType(a.statements, 'import')
            .find(s => s.from === st.from)
            ?.names?.some(n => n.from === tk.from)
        ? (DEFS.map(k => defCard(a, k, tk.text)).find(c => c !== null) ?? null)
        : fileCard(a, tk.text);
  return c ? { from: tk.from, to: tk.to, ...c } : null;
}
function fileCard(a: Analysis, path: string): Card | null {
  const at = filesAt(a.files, path);
  const list = contents(a, path);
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
    return trackCard(a, st.name);
  }
  if (tk.text === '_') tk.type = 'mark';
  const f = trackPlace(src, st.body, tk.from);
  if (tk.type === 'mark' || (f.place === 'head' && (tk.type === 'grid' || /^[xX]$/.test(tk.text)))) return markCard(tk);
  if (f.place === 'name') return stageCard(a, tk.text, soundsAt(a, st));
  const stage = f.stage ?? '';
  const type = a.words.synth.has(stage) ? 'synth' : 'fx';
  if (tk.type === 'name' && f.place === 'arg' && src[tk.to] === '=') return argCard(a, type, stage, tk.text);
  if (has(SIGNAL_WORDS, tk.text)) return card('moving value', SIGNAL_WORDS[tk.text]);
  if (f.place === 'head') {
    if (tk.type === 'note') {
      const [, letter, mark, octave] = /(.)([#b]?)(-?\d)/.exec(tk.text) ?? [];
      const midi = noteToMidi(letter, mark, octave);
      return { kind: 'note', title: tk.text, text: hz(midi), note: 'Plays at this pitch whatever the scale' };
    }
    if (tk.type === 'num')
      return /[*/@!?(]/.test(src[tk.from - 1])
        ? markCard({ ...tk, text: src[tk.from - 1] })
        : degreeCard(a, st, tk.text);
    if (tk.text === 'in') return { kind: 'bus', title: 'in', text: 'Sound sent from other tracks' };
    return defCard(a, 'synth', tk.text);
  }
  if (tk.type === 'grid' || /^[xX]$/.test(tk.text)) return markCard(tk);
  if (tk.type === 'name') {
    if (['duck', 'send', 'to'].includes(stage)) return trackCard(a, tk.text);
    if (f.stage === 'scale') return scaleCard(tk.text, f.words);
    if (f.stage === 'arp')
      return has(ARP_WORDS, tk.text) ? { kind: 'arp order', title: tk.text, text: ARP_WORDS[tk.text] } : null;
    return null;
  }
  if (f.value && src.slice(0, tk.from).trimEnd().endsWith('=')) return argCard(a, type, stage, f.value);
  return stageCard(a, stage, soundsAt(a, st)); // 値の上では、何の値かを見せる
}

const OPENING: Record<string, string> = { ']': '[', '>': '<', '}': '{', ')': '(' };
const PAIRED: Record<string, string> = { '[': '[ ]', '<': '< >', '{': '{ }', '(': '( )' };
function markCard(tk: Token): Card | null {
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
const scaleCard = (name: string, index: number): Card | null =>
  index === 0
    ? { kind: 'root', title: name, text: 'Degree 0 of the scale' }
    : has(SCALE_WORDS, name)
      ? { kind: 'scale', title: name, text: SCALE_WORDS[name], note: `In semitones: ${SCALES[name].join(' ')}` }
      : null;

/** 設定・scene・song の行 */
function describeLine(a: Analysis, st: Line, tk: Token): Card | null {
  if (tk.from === st.from)
    return has(SETTING_WORDS, tk.text)
      ? card('setting', SETTING_WORDS[tk.text])
      : has(KEYWORDS, tk.text)
        ? card('statement', KEYWORDS[tk.text])
        : null;
  if (st.word === 'scale') return scaleCard(tk.text, countWords(a.src.slice(st.from, tk.from)) - 1);
  if (has(SETTING_WORDS, st.word)) return card('setting', SETTING_WORDS[st.word]);
  if (tk.type === 'mark' && tk.text !== '-') return st.word === 'song' ? markCard(tk) : null;
  if (tk.text === '-') return { kind: 'symbol', title: '-', text: 'Leave this one out of the scene' };
  if (st.word === 'scene')
    return tk.text === 'all'
      ? { kind: 'scene', title: 'all', text: 'Every track' }
      : (trackCard(a, tk.text) ?? card('statement', KEYWORDS.scene));
  if (st.word === 'song') {
    const s = a.program.scenes.get(tk.text);
    return s
      ? { kind: 'scene', title: tk.text, text: s.size ? `Plays: ${[...s].join(' ')}` : 'Nothing plays' }
      : card('statement', KEYWORDS.song);
  }
  return null;
}

/** synth・fn・fx の式 */
function describeExpr(a: Analysis, st: Place & { word: Kind }, tk: Token): Card | null {
  if (tk.from === st.from) return card('statement', KEYWORDS[tk.text]);
  const d = definition(a.src, st);
  if (!d) return null;
  if (tk.from < d.body) {
    if (tk.text === d.name) return defCard(a, st.word, d.name);
    const p = d.params.find(q => q.name === tk.text);
    return p ? localCard(st.word, p) : null;
  }
  if (tk.type === 'num') return callCard(a, d, tk.from);
  if (tk.type === 'mark')
    return tk.text === '|'
      ? { kind: 'symbol', title: '|', text: 'a | f(b) is the same as f(a, b)' }
      : tk.text === ';'
        ? { kind: 'symbol', title: ';', text: 'Ends a named value. The expression goes on after it' }
        : null;
  const p = d.params.find(q => q.name === tk.text);
  if (p) return localCard(st.word, p);
  if (d.binds.some(b => b.name === tk.text))
    return { kind: 'local value', title: tk.text, text: 'Named inside this definition' };
  if (has(AMBIENT_WORDS, tk.text)) return { kind: 'value', title: tk.text, text: AMBIENT_WORDS[tk.text] };
  return funcCard(a, tk.text);
}
const localCard = (type: Kind, p: Params[number]): Card => ({
  kind: 'argument',
  title: p.value === undefined ? p.name : `${p.name}=${p.value}`,
  text: entry(ARG_WORDS, p.name) ?? (type === 'fn' ? 'Passed in to this function' : 'Can be changed where it is used'),
});
const funcCard = (a: Analysis, name: string): Card | null =>
  a.words.fn.has(name)
    ? defCard(a, 'fn', name)
    : isPart(name)
      ? { kind: 'built-in', title: signature(name, funcParams(name)), text: FUNC_WORDS[name] }
      : null;

/** 式の数字が、どの関数の何番目の引数か */
function callCard(a: Analysis, d: Definition, pos: number): Card | null {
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
  const card = funcCard(a, name);
  const params = a.words.fn.get(name)?.params ?? funcParams(name);
  return card && { ...card, at: params[marks.length + (pipe ? 1 : 0)]?.name };
}

/** pos の言葉が書かれている所。{ file, from, to } か null。file が null なら main */
export function origin(a: Analysis, pos: number): { file: string | null; from: number; to: number } | null {
  const st = statementAt(a.src, pos);
  if (!st) return null;
  const tk = tokenAt(
    a.src,
    st.from,
    st.end,
    pos,
    st.word === 'import' ? PATH_TOKEN : isKind(st.word) ? EXPR_TOKEN : TRACK_TOKEN,
  );
  if (!tk) return null;
  if (st.word === 'import' && tk.from !== st.from) {
    const p = filesAt(a.files, tk.text)[0];
    if (p) return { file: p, from: 0, to: 0 };
  }
  if (isTrack(st) && tk.from < st.body) return null;
  const order: Kind[] = isKind(st.word) ? ['fn'] : ['synth', 'fx', 'fn'];
  const d = order.map(k => a.words[k].get(tk.text)).find(x => x?.line);
  if (d && (tk.type === 'name' || st.word === 'import')) return { file: d.file, from: d.from, to: d.to };
  const t = isKind(st.word) ? undefined : trackSt(a, tk.text);
  return t ? { file: null, from: t.nameFrom, to: t.nameFrom + t.name.length } : null;
}
