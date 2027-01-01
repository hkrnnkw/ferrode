// カーソルがどこにあるか。書きかけの行は構文木にならないので、文字だけから判断する。

import { split } from './parser.ts';

/** ( ) の中に、また変換を書けるもの */
export const CHAIN = ['every', 'off', 'maybe', 'jux', 'toward'];

const NAME = /[\p{L}_][\p{L}\p{N}_]*/uy;
const HEAD = /[-!]?[ \t]*([\p{L}_][\p{L}\p{N}_]*)[ \t]*:/uy;
const at = (re: RegExp, s: string, i: number) => {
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
export function statementAt(src: string, pos: number): Place | null {
  const lineFrom = src.lastIndexOf('\n', pos - 1) + 1;
  const before = src.slice(lineFrom, pos);
  if (/(^|\s)#/.test(before)) return null;
  const st = split(src).find(s => s.from <= pos && pos <= s.end);
  if (!st) return { kind: 'start', from: pos, end: pos, word: '' };
  const m = at(HEAD, src, st.from);
  if (m && m.index + m[0].length <= st.end) {
    const body = st.from + m[0].length;
    const nameFrom = st.from + m[0].indexOf(m[1]);
    return { ...st, kind: 'track', name: m[1], nameFrom, nameTo: nameFrom + m[1].length, body };
  }
  const w = at(NAME, src, st.from);
  return { ...st, kind: !w || pos <= st.from + w[0].length ? 'start' : w[0], word: w?.[0] ?? '' };
}

/** 行の中の、読み進めた所 */
export interface Spot {
  /** 音の並び・「|」の後の名前・その引数 */
  place: 'head' | 'name' | 'arg';
  /** いちばん近い変換や音色の名前 */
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

/** トラックの行で、pos の手前までを読む */
export function trackPlace(src: string, from: number, pos: number): Spot {
  let f: Spot = { place: 'head', words: 0, named: [], chain: false, inside: false };
  const stack: Spot[] = [];
  for (let i = from; i < pos;) {
    const c = src[i];
    const prev = src[i - 1];
    if (c === '#' && /\s/.test(prev)) {
      const n = src.indexOf('\n', i);
      i = n < 0 ? pos : n;
      continue;
    }
    const w = at(NAME, src, i);
    if (w) {
      i += w[0].length;
      if (i > pos) break;
      if (f.place === 'name') f = { ...f, place: 'arg', stage: w[0], words: 0, named: [], value: null };
      else if (src[i] === '=') {
        f.named.push(w[0]);
        f.value = w[0];
        i++;
      } else f.words++;
      continue;
    }
    if (c === '|') f = { ...f, place: 'name', stage: null, words: 0, named: [] };
    else if (c === '(' && f.place === 'arg' && f.stage && CHAIN.includes(f.stage) && /\s/.test(prev)) {
      stack.push(f);
      f = { place: f.stage === 'toward' ? 'head' : 'name', words: 0, named: [], chain: true, outer: f.stage };
    } else if ('([<{'.includes(c)) {
      stack.push(f);
      f = { ...f, inside: true };
    } else if (')]>}'.includes(c)) f = stack.pop() ?? f;
    else if (!/\s/.test(c) && (i === from || /[\s|]/.test(prev))) f.words++;
    i++;
  }
  return f;
}

export type Definition = NonNullable<ReturnType<typeof definition>>;
/** 定義の行。引数、途中の名前、本体の始まり */
export function definition(src: string, st: Place) {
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
export function tokenAt(src: string, from: number, end: number, pos: number, re: RegExp): Token | null {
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
