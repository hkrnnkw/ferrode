// カーソルがどこにあるか。書きかけの行は構文木にならないので、文字だけから判断する。

import { split } from './parser.js';

/** ( ) の中に、また変換を書けるもの */
export const CHAIN = ['every', 'off', 'maybe', 'jux', 'toward'];

const NAME = /[\p{L}_][\p{L}\p{N}_]*/uy;
const HEAD = /[-!]?[ \t]*([\p{L}_][\p{L}\p{N}_]*)[ \t]*:/uy;
const at = (re, s, i) => {
  re.lastIndex = i;
  return re.exec(s);
};

/** pos を含む文と、その種類 */
export function statementAt(src, pos) {
  const lineFrom = src.lastIndexOf('\n', pos - 1) + 1;
  const before = src.slice(lineFrom, pos);
  if (/(^|\s)#/.test(before)) return { kind: 'comment' };
  const st = split(src).find(s => s.from <= pos && pos <= s.end);
  if (!st) return { kind: 'start', from: pos, end: pos };
  const m = at(HEAD, src, st.from);
  if (m && m.index + m[0].length <= st.end) {
    const body = st.from + m[0].length;
    const nameFrom = st.from + m[0].indexOf(m[1]);
    return { ...st, kind: 'track', name: m[1], nameFrom, nameTo: nameFrom + m[1].length, body };
  }
  const w = at(NAME, src, st.from);
  return { ...st, kind: !w || pos <= st.from + w[0].length ? 'start' : w[0], word: w?.[0] ?? '' };
}

/** トラックの行で、pos の手前までを読む。{ place: 'head' | 'name' | 'arg', stage, words, named, chain } */
export function trackPlace(src, from, pos) {
  let f = { place: 'head', words: 0, named: [], chain: false, inside: false };
  const stack = [];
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
    else if (c === '(' && f.place === 'arg' && CHAIN.includes(f.stage) && /\s/.test(prev)) {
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

/** 定義の行。引数、途中の名前、本体の始まり */
export function definition(src, st) {
  const text = src.slice(st.from, st.end);
  const m = /^(?:synth|fn|fx)\s+([\p{L}_][\p{L}\p{N}_]*)\s*(?:\(([^)]*)\))?\s*=/u.exec(text);
  if (!m) return null;
  const params = [...(m[2] ?? '').matchAll(/([\p{L}_][\p{L}\p{N}_]*)\s*(?:=\s*(-?[\d.]+))?/gu)].map(p => ({
    name: p[1],
    value: p[2],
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
export function tokenAt(src, from, end, pos, re) {
  for (const m of src.slice(from, end).matchAll(re)) {
    const f = from + m.index;
    const t = f + m[0].length;
    if (f <= pos && pos < t)
      return { from: f, to: t, text: m[0], type: Object.keys(m.groups).find(k => m.groups[k] !== undefined) };
    if (f > pos) break;
  }
  return null;
}

/** 空白で区切った語の数 */
export const countWords = s => s.trim().split(/\s+/).length;
