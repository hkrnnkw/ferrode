// エディタの手助け: 言葉の説明(describe)と、入力の候補(complete)。
// 書きかけの行は構文木にならないので、カーソルより前の文字だけから場所を判断する。

import { FUNCS } from '../dsp/synth.js';
import { compile, degreeToMidi, parseScale, SCALES, PARAMS } from './compile.js';
import { lint, lintModule, soundsOf, usesPitch } from './lint.js';
import { DEFS, filesAt, NONE } from './modules.js';
import { parse, split, noteToMidi, STAGES } from './parser.js';
import { PRELUDE } from './prelude.js';
import {
  STAGE_WORDS,
  PARAM_WORDS,
  SETTING_WORDS,
  KEYWORDS,
  SIGNAL_WORDS,
  FUNC_WORDS,
  AMBIENT_WORDS,
  ARG_WORDS,
  SCALE_WORDS,
  ARP_WORDS,
  MARKS,
} from './words.js';

const has = Object.hasOwn;
const ROUTE = ['send', 'to', 'level', 'duck', 'tilt'];
const CHAIN = ['every', 'off', 'maybe', 'jux', 'toward'];
const OUTSIDE_FX = ['freq', 'vel'];

/* ---------- 下調べ ---------- */

/** 定義の一覧。説明は定義のすぐ上の注釈から取る */
function glossary(src, statements, own, file = null) {
  const out = { synth: new Map(), fn: new Map(), fx: new Map() };
  for (const st of statements)
    if (out[st.type]) {
      const above = src.slice(0, st.from).split('\n').slice(0, -1);
      const doc = [];
      while (above.length && /^\s*#/.test(above.at(-1))) doc.unshift(above.pop().replace(/^\s*#\s?/, ''));
      out[st.type].set(st.name, {
        params: st.params,
        doc: doc.join(' ').trim(),
        line: own ? src.slice(0, st.from).split('\n').length : 0,
        file,
        from: st.nameFrom,
        to: st.nameTo,
      });
    }
  return out;
}
const STANDARD = glossary(PRELUDE, parse(PRELUDE).statements, false);

const GLOSS = new WeakMap();
const glossOf = m => GLOSS.get(m) ?? GLOSS.set(m, glossary(m.src, m.statements, true, m.path)).get(m);
/** そのファイルの中で使える言葉。標準のもの、取り込んだもの、自分で定義したものの順に重ねる */
function wordsIn(statements, mine, modules) {
  const words = {};
  for (const k of DEFS) words[k] = new Map(STANDARD[k]);
  for (const st of statements)
    for (const g of st.gives ?? []) {
      const d = glossOf(modules.get(g.path))[g.kind].get(g.name);
      if (d) words[g.kind].set(g.name, d);
    }
  for (const k of DEFS) for (const [n, d] of mine[k]) words[k].set(n, d);
  return words;
}

/** いまの文字を調べた結果。演奏中の内容には触らない。files は main のほかのファイル */
export function analyze(src, prev = null, files = NONE) {
  const made = compile(src, prev, files);
  return {
    src,
    file: null,
    files,
    ...made,
    warnings: lint(made),
    words: wordsIn(made.statements, glossary(src, made.statements, true), made.modules),
  };
}
/** 同じ結果を、main 以外のファイルを開いているつもりで見る */
export function look(a, path) {
  const m = path && a.modules.get(path);
  return m
    ? {
        ...a,
        file: path,
        src: m.src,
        statements: m.statements,
        errors: m.errors,
        warnings: lintModule(m).map(w => ({ ...w, file: path })),
        words: wordsIn(m.statements, glossOf(m), a.modules),
      }
    : { ...a, errors: a.errors.filter(e => !e.file) };
}

/** ファイルが定義しているもの。{ kind, name, doc } の並び */
export const contents = (a, path) =>
  filesAt(a.files, path).flatMap(p => {
    const m = a.modules.get(p);
    const g = glossOf(m);
    return DEFS.flatMap(kind =>
      [...g[kind]].map(([name, d]) => ({ kind, name, params: d.params, doc: d.doc, path: p })),
    );
  });

/* ---------- 場所の判断 ---------- */

const NAME = /[\p{L}_][\p{L}\p{N}_]*/uy;
const HEAD = /[-!]?[ \t]*([\p{L}_][\p{L}\p{N}_]*)[ \t]*:/uy;
const at = (re, s, i) => {
  re.lastIndex = i;
  return re.exec(s);
};

/** pos を含む文と、その種類 */
function statementAt(src, pos) {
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
function trackPlace(src, from, pos) {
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
function definition(src, st) {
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

/* ---------- 説明 ---------- */

const NOTES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const noteName = midi => `${NOTES[((Math.round(midi) % 12) + 12) % 12]}${Math.floor(Math.round(midi) / 12) - 1}`;
const hz = midi => `${(440 * 2 ** ((midi - 69) / 12)).toFixed(1)} Hz`;
const signature = (name, params) =>
  params.length
    ? `${name}(${params.map(p => (p.value === undefined ? p.name : `${p.name}=${p.value}`)).join(', ')})`
    : name;
const funcParams = name => FUNCS[name].params.map(([n, value]) => ({ name: n, value }));

const card = (kind, [title, text, example]) => ({ kind, title, text, example });
/** 音色・fx・部品 */
function defCard(a, type, name) {
  const d = a.words[type].get(name);
  if (!d) return null;
  const kind = { synth: 'sound', fx: 'effect', fn: 'function' }[type];
  const args =
    type === 'fn' ? [] : d.params.map(p => ({ name: p.name, value: p.value, text: ARG_WORDS[p.name] ?? '' }));
  const where = d.file && d.file !== a.file ? `Defined in ${d.file}, line ${d.line}` : `Defined on line ${d.line}`;
  return {
    kind,
    title: signature(name, d.params),
    text: d.doc || (d.line ? `${where}. Write a # comment right above it and it shows up here` : ''),
    args,
    note: d.doc && d.line ? where : '',
  };
}
function argCard(a, type, owner, name) {
  const p = a.words[type]?.get(owner)?.params.find(q => q.name === name);
  return (
    p && {
      kind: `argument of ${owner}`,
      title: `${name}=${p.value}`,
      text: `${ARG_WORDS[name] ?? 'Used inside the expression'}. Defaults to ${p.value}`,
    }
  );
}
function trackCard(a, name) {
  const st = a.statements.find(s => s.type === 'track' && s.name === name);
  const t = a.program.tracks.get(name);
  if (!t) return null;
  const line = st ? a.src.slice(st.from, st.end).split('\n')[0].trim() : '';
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
function stageCard(a, name, sounds = []) {
  if (has(STAGE_WORDS, name)) return card('transform', STAGE_WORDS[name]);
  if (has(PARAM_WORDS, name)) return card('parameter', PARAM_WORDS[name]);
  if (a.program.params.has(name)) {
    const owner = [...sounds].find(s => a.words.synth.get(s)?.params.some(p => p.name === name));
    if (owner) return argCard(a, 'synth', owner, name);
    const who = [...a.words.synth].filter(([, d]) => d.params.some(p => p.name === name)).map(([n]) => n);
    return {
      kind: 'sound argument',
      title: `${name} value`,
      text: ARG_WORDS[name] ?? '',
      note: `Sounds that have it: ${who.join(' ')}`,
    };
  }
  return defCard(a, 'synth', name) ?? defCard(a, 'fx', name);
}

/** この行が鳴らす音色。書きかけで読めない行は、文字から見当を付ける */
function soundsAt(a, st) {
  const t = a.statements.find(s => s.type === 'track' && s.name === st.name);
  if (t) return soundsOf(t, a.program);
  const known = re =>
    [...a.src.slice(st.body, st.end).matchAll(re)].map(m => m[1]).filter(n => a.program.synths.has(n));
  const staged = known(/\|\s*([\p{L}_][\p{L}\p{N}_]*)/gu);
  return new Set(staged.length ? staged.slice(-1) : known(/([\p{L}_][\p{L}\p{N}_]*)/gu));
}

/** 並びの中の数字が、どの高さになるか */
function degreeCard(a, st, text) {
  const t = a.statements.find(s => s.type === 'track' && s.name === st.name);
  const sounds = soundsAt(a, st);
  const defs = [...sounds].map(n => a.program.synths.get(n)).filter(Boolean);
  if (defs.length && !defs.some(usesPitch))
    return {
      kind: 'pattern',
      title: text,
      text: `One hit. ${[...sounds].join(', ')} ignores pitch, so every number sounds the same`,
    };
  let scale = a.program.scale;
  const own = t?.stages.findLast(s => s.name === 'scale');
  if (own)
    try {
      scale = parseScale(own.args[0], own.args[1]);
    } catch {
      /* 誤りは別に知らせている */
    }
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

/** 並びと変換の行で、pos にあるひとまとまりの文字 */
const TRACK_TOKEN =
  /(?<grid>(?=\.*[xX])[xX.]{2,}(?![\p{L}\p{N}]))|(?<note>[a-gA-G][#b]?-?\d(?![\p{L}\p{N}]))|(?<num>-?(?:\d+(?:\.\d+)?|\.\d+))|(?<name>[\p{L}_][\p{L}\p{N}_]*#?)|(?<mark>\.\.|[^\s])/gu;
const PATH_TOKEN = /(?<name>[\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*)/gu;
const EXPR_TOKEN = /(?<num>(?:\d+(?:\.\d+)?|\.\d+))|(?<name>[\p{L}_][\p{L}\p{N}_]*)|(?<mark>[^\s])/gu;
function tokenAt(src, from, end, pos, re) {
  for (const m of src.slice(from, end).matchAll(re)) {
    const f = from + m.index;
    const t = f + m[0].length;
    if (f <= pos && pos < t)
      return { from: f, to: t, text: m[0], type: Object.keys(m.groups).find(k => m.groups[k] !== undefined) };
    if (f > pos) break;
  }
  return null;
}

/** pos の文字が何を意味するか。{ from, to, kind, title, text, args?, example?, note?, at? } か null */
export function describe(a, pos) {
  const { src } = a;
  const st = statementAt(src, pos);
  if (st.kind === 'comment' || st.from === undefined) return null;
  if (st.word === 'import') return describeImport(a, st, pos);
  const expr = DEFS.includes(st.word);
  const tk = tokenAt(src, st.from, st.end, pos, expr ? EXPR_TOKEN : TRACK_TOKEN);
  if (!tk) return null;
  const c = st.kind === 'track' ? describeTrack(a, st, tk) : expr ? describeExpr(a, st, tk) : describeLine(a, st, tk);
  return c ? { from: tk.from, to: tk.to, ...c } : null;
}

/** import の行。ファイルの上では、その中身を見せる */
function describeImport(a, st, pos) {
  const tk = tokenAt(a.src, st.from, st.end, pos, PATH_TOKEN);
  if (!tk) return null;
  const c =
    tk.from === st.from || (tk.text === 'from' && /\s\S/.test(a.src.slice(tk.to, st.end)))
      ? card('statement', KEYWORDS.import)
      : a.statements.find(s => s.from === st.from)?.names?.some(n => n.from === tk.from)
        ? DEFS.map(k => defCard(a, k, tk.text)).find(Boolean)
        : fileCard(a, tk.text);
  return c ? { from: tk.from, to: tk.to, ...c } : null;
}
function fileCard(a, path) {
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

/** pos の言葉が書かれている所。{ file, from, to } か null。file が null なら main */
export function origin(a, pos) {
  const st = statementAt(a.src, pos);
  if (st.kind === 'comment' || st.from === undefined) return null;
  const tk = tokenAt(
    a.src,
    st.from,
    st.end,
    pos,
    st.word === 'import' ? PATH_TOKEN : DEFS.includes(st.word) ? EXPR_TOKEN : TRACK_TOKEN,
  );
  if (!tk) return null;
  if (st.word === 'import' && tk.from !== st.from) {
    const p = filesAt(a.files, tk.text)[0];
    if (p) return { file: p, from: 0, to: 0 };
  }
  if (st.kind === 'track' && tk.from < st.body) return null;
  const order = DEFS.includes(st.word) ? ['fn'] : ['synth', 'fx', 'fn'];
  const d = order.map(k => a.words[k].get(tk.text)).find(x => x?.line);
  if (d && (tk.type === 'name' || st.word === 'import')) return { file: d.file, from: d.from, to: d.to };
  const t = !DEFS.includes(st.word) && a.statements.find(s => s.type === 'track' && s.name === tk.text);
  return t ? { file: null, from: t.nameFrom, to: t.nameFrom + t.name.length } : null;
}

function describeTrack(a, st, tk) {
  const { src } = a;
  if (tk.from < st.body) {
    if (tk.text === '-') return { kind: 'symbol', title: '-', text: 'Mute this track' };
    if (tk.text === '!') return { kind: 'symbol', title: '!', text: 'Play only this track (solo)' };
    return trackCard(a, st.name);
  }
  if (tk.text === '_') tk.type = 'mark';
  const f = trackPlace(src, st.body, tk.from);
  if (tk.type === 'mark' || (f.place === 'head' && (tk.type === 'grid' || /^[xX]$/.test(tk.text))))
    return markCard(tk, f);
  if (f.place === 'name') return stageCard(a, tk.text, soundsAt(a, st));
  const type = f.stage && a.words.synth.has(f.stage) ? 'synth' : 'fx';
  if (tk.type === 'name' && f.place === 'arg' && src[tk.to] === '=') return argCard(a, type, f.stage, tk.text);
  if (has(SIGNAL_WORDS, tk.text)) return card('moving value', SIGNAL_WORDS[tk.text]);
  if (f.place === 'head') {
    if (tk.type === 'note') {
      const m = /(.)([#b]?)(-?\d)/.exec(tk.text);
      const midi = noteToMidi(m[1], m[2], m[3]);
      return { kind: 'note', title: tk.text, text: hz(midi), note: 'Plays at this pitch whatever the scale' };
    }
    if (tk.type === 'num')
      return /[*/@!?(]/.test(src[tk.from - 1])
        ? markCard({ ...tk, text: src[tk.from - 1] }, f)
        : degreeCard(a, st, tk.text);
    if (tk.text === 'in') return { kind: 'bus', title: 'in', text: 'Sound sent from other tracks' };
    return defCard(a, 'synth', tk.text);
  }
  if (tk.type === 'grid' || /^[xX]$/.test(tk.text)) return markCard(tk, f);
  if (tk.type === 'name') {
    if (['duck', 'send', 'to'].includes(f.stage)) return trackCard(a, tk.text);
    if (f.stage === 'scale') return scaleCard(tk.text, f.words);
    if (f.stage === 'arp')
      return has(ARP_WORDS, tk.text) ? { kind: 'arp order', title: tk.text, text: ARP_WORDS[tk.text] } : null;
    return null;
  }
  if (f.value && src.slice(0, tk.from).trimEnd().endsWith('=')) return argCard(a, type, f.stage, f.value);
  return stageCard(a, f.stage, soundsAt(a, st)); // 値の上では、何の値かを見せる
}

function markCard(tk) {
  const key =
    tk.type === 'grid' || /^[xX]$/.test(tk.text)
      ? 'x'
      : ({ ']': '[', '>': '<', '}': '{', ')': '(' }[tk.text] ?? tk.text);
  if (tk.text === '..') return { kind: 'symbol', title: '0..7', text: 'The numbers from 0 up to 7' };
  const m = MARKS.find(([k]) => k === key);
  if (!m) return null;
  return {
    kind: key === 'x' ? 'rhythm' : 'symbol',
    title: key === 'x' ? tk.text : ({ '[': '[ ]', '<': '< >', '{': '{ }', '(': '( )' }[key] ?? key),
    text: m[1],
    example: m[2],
  };
}
const scaleCard = (name, index) =>
  index === 0
    ? { kind: 'root', title: name, text: 'Degree 0 of the scale' }
    : has(SCALE_WORDS, name)
      ? { kind: 'scale', title: name, text: SCALE_WORDS[name], note: `In semitones: ${SCALES[name].join(' ')}` }
      : null;

/** 設定・scene・song の行 */
function describeLine(a, st, tk) {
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
const countWords = s => s.trim().split(/\s+/).length;

/** synth・fn・fx の式 */
function describeExpr(a, st, tk) {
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
const localCard = (type, p) => ({
  kind: 'argument',
  title: p.value === undefined ? p.name : `${p.name}=${p.value}`,
  text: ARG_WORDS[p.name] ?? (type === 'fn' ? 'Passed in to this function' : 'Can be changed where it is used'),
});
const funcCard = (a, name) =>
  a.words.fn.has(name)
    ? defCard(a, 'fn', name)
    : has(FUNCS, name)
      ? { kind: 'built-in', title: signature(name, funcParams(name)), text: FUNC_WORDS[name] }
      : null;

/** 式の数字が、どの関数の何番目の引数か */
function callCard(a, d, pos) {
  let depth = 0;
  let index = 0;
  for (let i = pos - 1; i >= d.body; i--) {
    const c = a.src[i];
    if (c === ')') depth++;
    else if (c === ',' && !depth) index++;
    else if (c === ';' && !depth) return null;
    else if (c === '(' && depth-- === 0) {
      const m = /(\|\s*)?([\p{L}_][\p{L}\p{N}_]*)$/u.exec(a.src.slice(d.body, i));
      if (!m) {
        depth = 0;
        continue;
      } // ただの括弧なら、その外側を見る
      const c2 = funcCard(a, m[2]);
      const params = a.words.fn.get(m[2])?.params ?? (has(FUNCS, m[2]) ? funcParams(m[2]) : []);
      return c2 && { ...c2, at: params[index + (m[1] ? 1 : 0)]?.name };
    }
  }
  return null;
}

/* ---------- 候補 ---------- */

/** 名前で探し、合うものがなければ説明の言葉から探す(reverb と打つと hall や room が出る)。行頭では新しい名前を打つことが多いので、名前だけで探す */
function match(items, q, meaning, say) {
  const s = q.toLowerCase();
  const score = it => {
    const n = it.label.toLowerCase();
    if (n.startsWith(s)) return 0;
    if (s.length > 1 && n.includes(s)) return 1;
    if (meaning && s.length > 2 && ` ${it.text ?? ''}`.toLowerCase().includes(` ${s}`)) return 2;
    if (meaning && s.length > 1 && /[^\x00-\x7f]/.test(s) && say(it.text ?? '').includes(s)) return 2;
    if (s.length > 2) {
      let i = 0;
      for (const c of n) if (c === s[i]) i++;
      if (i === s.length) return 3;
    }
    return -1;
  };
  const found = items.map((it, i) => [score(it), i, it]).filter(([k]) => k >= 0);
  const named = found.some(([k]) => k < 2);
  return found
    .filter(([k]) => !named || k !== 2)
    .sort((x, y) => x[0] - y[0] || x[1] - y[1])
    .map(x => x[2]);
}

/**
 * pos に入る言葉の候補。
 * @returns {{ from, to, items: { label, kind, text, insert, caret }[], eager } | null}
 *   say は説明文を別の言語に直す関数。渡すと、その言語の言葉でも探せる
 *   caret は挿入した後のカーソルの位置(insert の中)。eager は、まだ何も打っていなくても見せてよい場所か
 */
export function complete(a, pos, say = x => x) {
  const { src } = a;
  const st = statementAt(src, pos);
  const path = st.kind === 'import';
  const before = (path ? /[\p{L}\p{N}_/-]*$/u : /[\p{L}_][\p{L}\p{N}_]*$/u).exec(src.slice(0, pos))?.[0] ?? '';
  const from = pos - before.length;
  const to = pos + (path ? /^[\p{L}\p{N}_/-]*/u : /^[\p{L}\p{N}_]*/u).exec(src.slice(pos))[0].length;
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

const word = (kind, table) => Object.entries(table).map(([label, [, text]]) => ({ label, kind, text }));
const withSpace = (it, rest) => (/^[ \t]/.test(rest) ? it : { ...it, insert: `${it.label} ¦` });

function candidates(a, st, from, rest) {
  const { src } = a;
  const tracks = [...a.program.tracks.values()];
  const trackItem = t => ({ label: t.name, kind: t.bus ? 'bus' : 'track', text: trackCard(a, t.name)?.example ?? '' });
  if (st.kind === 'comment') return null;
  if (st.kind === 'start') {
    if (from !== (st.word ? st.from : from) || src.lastIndexOf('\n', from - 1) + 1 !== from) return null;
    return {
      items: [
        ...(a.file ? [] : word('setting', SETTING_WORDS)),
        ...word('statement', KEYWORDS).filter(it => !a.file || [...DEFS, 'import'].includes(it.label)),
      ].map(it => withSpace(it, rest)),
    };
  }
  if (st.kind === 'track') {
    if (from < st.body) return null;
    const voiced = [...src.slice(st.body, from).matchAll(/[\p{L}_][\p{L}\p{N}_]*/gu)].some(m =>
      a.program.synths.has(m[0]),
    );
    return trackCandidates(a, st, { ...trackPlace(src, st.body, from), voiced }, rest, tracks, trackItem);
  }
  if (DEFS.includes(st.kind)) return exprCandidates(a, st, from, rest);
  const head = src.slice(st.from, from);
  if (st.kind === 'import') return importItems(a, st, head, rest);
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
function importItems(a, st, head, rest) {
  const paths = [...a.files.keys()].filter(p => p !== a.file);
  const folders = [...new Set(paths.filter(p => p.includes('/')).map(p => p.slice(0, p.lastIndexOf('/'))))].filter(
    p => !paths.includes(p),
  );
  const file = path => ({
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
    kind: { synth: 'sound', fx: 'effect', fn: 'function' }[d.kind],
    text: d.doc || `Defined in ${d.path}`,
    ...(source || /,\s*$/.test(head) ? {} : { insert: `${d.name} from ${d.path}` }),
  }));
  return { eager: true, items: source || /,\s*$/.test(head) ? names : [...all, ...names] };
}

/** まだ取り込んでいないファイルの定義。選ぶと import の行も足す(bring) */
const waiting = (a, kinds) =>
  [...a.modules.values()]
    .filter(m => m.path !== a.file)
    .flatMap(m => contents(a, m.path))
    .filter(d => kinds.includes(d.kind) && !a.words[d.kind].has(d.name))
    .map(d => ({
      label: d.name,
      kind: { synth: 'sound', fx: 'effect', fn: 'function' }[d.kind],
      params: d.params,
      text: `${d.doc || signature(d.name, d.params)}. Adds: import ${d.path}`,
      bring: d.path,
    }));

const scaleItems = index =>
  index === 0
    ? { items: ['c', 'd', 'e', 'f', 'g', 'a', 'b'].map(label => ({ label, kind: 'root', text: '' })) }
    : index === 1
      ? { eager: true, items: Object.entries(SCALE_WORDS).map(([label, text]) => ({ label, kind: 'scale', text })) }
      : null;

function trackCandidates(a, st, f, rest, tracks, trackItem) {
  const pg = a.program;
  const defs = (type, kind) =>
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
      .filter(it => (top || !ROUTE.includes(it.label)) && (!bus || ROUTE.includes(it.label)))
      .map(it =>
        CHAIN.includes(it.label)
          ? {
              ...it,
              insert: {
                every: 'every 4 (¦)',
                off: 'off 1/8 (¦)',
                maybe: 'maybe 0.3 (¦)',
                jux: 'jux (¦)',
                toward: 'toward 0.5 (¦)',
              }[it.label],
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
      ...own.map(label => ({ label, kind: 'argument', text: ARG_WORDS[label] ?? '' })),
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
  if (has(STAGES, f.stage)) return signalItems(f);
  const type = !pg.params.has(f.stage) && (pg.synths.has(f.stage) ? 'synth' : pg.fx.has(f.stage) ? 'fx' : null);
  const args = type
    ? (a.words[type].get(f.stage)?.params ?? [])
        .filter(p => !f.named.includes(p.name))
        .map(p => ({
          label: `${p.name}=`,
          kind: 'argument',
          text: `${ARG_WORDS[p.name] ?? 'Argument'}. Defaults to ${p.value}`,
        }))
    : [];
  return { items: [...args, ...(type === 'synth' && !f.named.length ? [] : (signalItems(f)?.items ?? []))] };
}
/** 動く値を書けるのは、パターンを受け取る所だけ */
const signalItems = f =>
  STAGES[f.stage]?.every(k => !k.startsWith('pat'))
    ? null
    : { items: word('moving value', SIGNAL_WORDS).map(it => ({ ...it, insert: `${it.label}(¦)` })) };

function exprCandidates(a, st, from, rest) {
  const d = definition(a.src, st);
  if (!d || from < d.body) return null;
  const piped = /\|\s*$/.test(a.src.slice(d.body, from));
  const fx = st.kind === 'fx';
  const open = rest.startsWith('(');
  const fn = (label, kind, params, text) => {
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
    ...Object.keys(FUNCS)
      .filter(n => !a.words.fn.has(n) && !(fx && FUNCS[n].note))
      .map(n => fn(n, 'built-in', funcParams(n), FUNC_WORDS[n])),
  ];
  if (piped)
    return {
      eager: true,
      items: funcs.filter(it => it.bring || (a.words.fn.get(it.label)?.params ?? funcParams(it.label)).length),
    };
  const locals = [
    ...d.params.map(p => ({ label: p.name, kind: 'argument', text: ARG_WORDS[p.name] ?? '' })),
    ...d.binds.filter(b => b.from < from).map(b => ({ label: b.name, kind: 'local value', text: '' })),
  ];
  const taken = new Set(locals.map(l => l.label));
  const ambient = Object.entries(AMBIENT_WORDS)
    .filter(([n]) => !taken.has(n) && (n === 'in' ? fx : !(fx && OUTSIDE_FX.includes(n))))
    .map(([label, text]) => ({ label, kind: 'value', text }));
  return { items: [...locals, ...ambient, ...funcs.filter(it => !taken.has(it.label))] };
}
