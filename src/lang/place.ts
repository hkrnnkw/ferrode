// カーソルがどこにあるか。書きかけの行は構文木にならないので、文字だけから判断する。

import { getNewName } from './names.ts';
import { split } from './parser.ts';

/** ( ) の中に、また変換を書けるもの */
export const CHAIN = ['every', 'copy', 'maybe', 'sides', 'toward'];

const NAME = /[\p{L}_][\p{L}\p{N}_]*/uy;
const HEAD = /[-!]?[ \t]*([\p{L}_][\p{L}\p{N}_]*)[ \t]*:/uy;
const matchAt = (re: RegExp, s: string, i: number) => {
  re.lastIndex = i;
  return re.exec(s);
};

/** コードの行。kind は 'start'(行頭の言葉の途中)か、synth や scale などの行頭の言葉 */
export interface Line {
  kind: string;
  from: number;
  end: number;
  word: string;
}
/** トラックの行。body は「:」の後 */
export interface TrackLine {
  kind: 'track';
  from: number;
  end: number;
  word?: undefined;
  name: string;
  nameFrom: number;
  nameTo: number;
  body: number;
}
export type Place = Line | TrackLine;
export const isTrack = (st: Place): st is TrackLine => st.kind === 'track';

/** pos を含む文と、その種類。注釈の中なら null。まだ何もない行なら、word のない 'start' */
export function findStatement(src: string, pos: number): Place | null {
  const lineFrom = src.lastIndexOf('\n', pos - 1) + 1;
  const before = src.slice(lineFrom, pos);
  if (/(^|\s)#/.test(before)) return null;
  const st = split(src).find(s => s.from <= pos && pos <= s.end);
  if (!st) return { kind: 'start', from: pos, end: pos, word: '' };
  const m = matchAt(HEAD, src, st.from);
  if (m && m.index + m[0].length <= st.end) {
    const body = st.from + m[0].length;
    const nameFrom = st.from + m[0].indexOf(m[1]);
    return { ...st, kind: 'track', name: m[1], nameFrom, nameTo: nameFrom + m[1].length, body };
  }
  const w = matchAt(NAME, src, st.from);
  return { ...st, kind: !w || pos <= st.from + w[0].length ? 'start' : w[0], word: w?.[0] ?? '' };
}

/** 行の中の、読み進めた所 */
export interface Spot {
  /** 音の並び・「|」の後の名前・その引数 */
  place: 'head' | 'name' | 'arg';
  /** いちばん近い変換や音色の名前。変換とパラメータは、いまの名前にそろえてある */
  stage?: string | null;
  /** その後に書かれた語の数と、名前=値 の名前 */
  words: number;
  named: string[];
  /** いま値を書いている引数の名前 */
  value?: string | null;
  /** ( ) の中の変換の連なりか。outer はそれを持つ変換 */
  chain: boolean;
  outer?: string;
  /** 括弧の中か */
  inside?: boolean;
}

/** 注釈か、名前(すぐ後ろの = も見る)か、ほかの 1 文字 */
const PIECE = /(?<=\s)#[^\n]*|(?<name>[\p{L}_][\p{L}\p{N}_]*)(?<eq>=?)|[^]/gu;

/** トラックの行で、pos の手前までを読む */
export function findTrackPlace(src: string, from: number, pos: number): Spot {
  const outer: Spot[] = []; // 開いている括弧の、外側
  const read = (f: Spot, [c, name, eq]: RegExpExecArray, i: number): Spot => {
    const prev = src[i - 1];
    if (name) {
      if (f.place === 'name')
        return { ...f, place: 'arg', stage: getNewName('stage', name), words: 0, named: [], value: null };
      if (!eq) return { ...f, words: f.words + 1 };
      f.named.push(name); // 括弧の外側と同じ配列なので、閉じた後にも残る
      return { ...f, value: name };
    }
    if (c === '|') return { ...f, place: 'name', stage: null, words: 0, named: [] };
    if ('([<{'.includes(c)) {
      outer.push(f);
      if (c === '(' && f.place === 'arg' && f.stage && CHAIN.includes(f.stage) && /\s/.test(prev))
        return { place: f.stage === 'toward' ? 'head' : 'name', words: 0, named: [], chain: true, outer: f.stage };
      return { ...f, inside: true };
    }
    if (')]>}'.includes(c)) return outer.pop() ?? f;
    if (c[0] === '#' && /\s/.test(prev)) return f; // 注釈
    return !/\s/.test(c) && (i === from || /[\s|]/.test(prev)) ? { ...f, words: f.words + 1 } : f;
  };
  const re = new RegExp(PIECE);
  re.lastIndex = from;
  const lineEnd = src.indexOf('\n', pos);
  return [...src.slice(0, lineEnd < 0 ? undefined : lineEnd).matchAll(re)]
    .filter(({ index, 1: name }) => index + (name?.length ?? 1) <= pos) // 書きかけの名前は数えない
    .reduce((f, m) => read(f, m, m.index), { place: 'head', words: 0, named: [], chain: false, inside: false } as Spot);
}

export type Definition = NonNullable<ReturnType<typeof findDefinition>>;
/** 定義の行。引数、途中の名前、本体の始まり */
export function findDefinition(src: string, st: Place) {
  const text = src.slice(st.from, st.end);
  const m = /^(?:synth|fn|fx)\s+([\p{L}_][\p{L}\p{N}_]*)\s*(?:\(([^)]*)\))?\s*=/u.exec(text);
  if (!m) return null;
  const params = [...(m[2] ?? '').matchAll(/([\p{L}_][\p{L}\p{N}_]*)\s*(?:=\s*(-?[\d.]+))?/gu)].map(p => ({
    name: p[1],
    value: p[2] as string | undefined,
  }));
  const body = st.from + m[0].length;
  const binds = [...src.slice(body, st.end).matchAll(/(?:^|;)\s*([\p{L}_][\p{L}\p{N}_]*)\s*=/gu)].map(b => ({
    name: b[1],
    from: body + b.index + b[0].indexOf(b[1]),
  }));
  return { name: m[1], params, binds, body };
}

/** 並びと変換の行で、pos にあるひとまとまりの文字 */
export const TRACK_TOKEN =
  /(?<grid>(?=\.*[xX])[xX.]{2,}(?![\p{L}\p{N}]))|(?<note>[a-gA-G][#b]?-?\d(?![\p{L}\p{N}]))|(?<num>-?(?:\d+(?:\.\d+)?|\.\d+))|(?<name>[\p{L}_][\p{L}\p{N}_]*#?)|(?<mark>\.\.|[^\s])/gu;
export const PATH_TOKEN = /(?<name>[\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*)/gu;
export const EXPR_TOKEN = /(?<num>(?:\d+(?:\.\d+)?|\.\d+))|(?<name>[\p{L}_][\p{L}\p{N}_]*)|(?<mark>[^\s])/gu;
export interface Token {
  from: number;
  to: number;
  text: string;
  type: string;
}
export function findToken(src: string, from: number, end: number, pos: number, re: RegExp): Token | null {
  for (const m of src.slice(from, end).matchAll(re)) {
    const f = from + m.index;
    const t = f + m[0].length;
    if (f <= pos && pos < t)
      return {
        from: f,
        to: t,
        text: m[0],
        type: Object.entries(m.groups ?? {}).find(([, v]) => v !== undefined)?.[0] ?? '',
      };
    if (f > pos) break;
  }
  return null;
}

/** 空白で区切った語の数 */
export const countWords = (s: string) => s.trim().split(/\s+/).length;
