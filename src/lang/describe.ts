// 言葉の説明の札と、その言葉が書かれている所

import { FUNCS } from '../dsp/synth.ts';
import { contents } from './analyze.ts';
import { soundsOf, usesPitch } from './lint.ts';
import { DEFS, filesAt } from './modules.ts';
import { noteToMidi } from './parser.ts';
import {
  countWords,
  definition,
  EXPR_TOKEN,
  PATH_TOKEN,
  statementAt,
  tokenAt,
  TRACK_TOKEN,
  trackPlace,
} from './place.ts';
import { degreeToMidi, parseScale, SCALES } from './scales.ts';
import {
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

const has = Object.hasOwn;

const NOTES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const noteName = midi => `${NOTES[((Math.round(midi) % 12) + 12) % 12]}${Math.floor(Math.round(midi) / 12) - 1}`;
const hz = midi => `${(440 * 2 ** ((midi - 69) / 12)).toFixed(1)} Hz`;
export const signature = (name, params) =>
  params.length
    ? `${name}(${params.map(p => (p.value === undefined ? p.name : `${p.name}=${p.value}`)).join(', ')})`
    : name;
export const funcParams = name => FUNCS[name].params.map(([n, value]) => ({ name: n, value }));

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
export function trackCard(a, name) {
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
export function soundsAt(a, st) {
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
