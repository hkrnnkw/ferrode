// 文法としては正しいが、書いた意味がなさそうな所を見つける。
// エンジンの実際の動きに合わせて判定し、確かに効かないものだけを知らせる。

import { F } from '../core/fraction.js';
import { STAGES } from './parser.js';

const COMMON = ['gain', 'pan', 'len', 'lpf', 'res', 'hpf', 'drive', 'crush', 'room', 'echo', 'glide'];
const BARS = 16; // 鳴るかどうかを確かめる小節数

/** 並びの中の葉(数・音名・x・音色名)を集める。くり返しの回数などの数は含めない */
export function leaves(n, out = []) {
  if (!n) return out;
  if (n.items) for (const i of n.items) leaves(i.node ?? i, out);
  else if (n.body) leaves(n.body, out);
  else if (n.node) leaves(n.node, out);
  else out.push(n);
  return out;
}

/** 動かない一つの数なら、その値 */
const fixed = n => (n?.k === 'num' ? n.v : n?.k === 'seq' && n.items.length === 1 ? fixed(n.items[0].node) : undefined);

/** 入れ子の変換も含めて、書かれた順に [変換, 深さ] を並べる。中の変換は、それを含む変換より先に来る */
function flat(stages, depth = 0, out = []) {
  for (const s of stages) {
    for (const a of s.args) if (a.k === 'chain') flat(a.stages, depth + 1, out);
    out.push([s, depth]);
  }
  return out;
}

const kindOf = (name, pg) =>
  Object.hasOwn(STAGES, name)
    ? 'stage'
    : pg.params.has(name)
      ? 'param'
      : pg.synths.has(name)
        ? 'synth'
        : pg.fx.has(name)
          ? 'fx'
          : null;

/** トラックが鳴らしうる音色の名前 */
export function soundsOf(st, pg) {
  const top = st.stages.findLastIndex(s => kindOf(s.name, pg) === 'synth');
  const out = new Set(
    st.stages
      .slice(Math.max(0, top))
      .flatMap(s => s.args.filter(a => a.k === 'part').flatMap(a => [...soundsOf(a, pg)])),
  );
  for (const n of flat(st.stages.slice(Math.max(0, top)))
    .filter(([s]) => kindOf(s.name, pg) === 'synth')
    .map(([s]) => s.name))
    out.add(n);
  if (top < 0)
    for (const l of leaves(st.head))
      if (l.k === 'word') out.add(l.v);
      else if (l.k !== 'rest') out.add('pluck');
  return out;
}

/** 解決済みの式が name を読むか。引数や途中の名前に隠されていれば別物 */
function reads(e, name) {
  switch (e.op) {
    case 'num':
      return false;
    case 'var':
      return e.v === name;
    case 'let':
      for (const b of e.binds) {
        if (reads(b.expr, name)) return true;
        if (b.name === name) return false;
      }
      return reads(e.body, name);
    case 'user':
      return e.args.some(a => reads(a, name)) || (!e.params.includes(name) && reads(e.body, name));
    default:
      return e.args.some(a => reads(a, name));
  }
}
const pitched = new WeakMap();
/** 音の高さを使う音色か(bd や hh は使わない) */
export function usesPitch(def) {
  if (!def?.body) return true;
  if (!pitched.has(def)) pitched.set(def, !def.params.some(p => p.name === 'freq') && reads(def.body.body, 'freq'));
  return pitched.get(def);
}

/** 解決前の式に出てくる名前 */
function namesIn(e, out = new Set()) {
  if (e.v !== undefined && e.op !== 'num') out.add(e.v);
  for (const b of e.binds ?? []) namesIn(b.expr, out);
  if (e.body) namesIn(e.body, out);
  for (const a of e.args ?? []) namesIn(a, out);
  return out;
}

const NOTHING = 'changes nothing';
/** 動かない数を渡したときに、効かないか音が消える値 */
const CONSTANT = {
  fast: v => (v <= 0 ? 'Zero or less makes no sound' : v === 1 && `A factor of 1 ${NOTHING}`),
  slow: v => (v <= 0 ? 'Zero or less makes no sound' : v === 1 && `A factor of 1 ${NOTHING}`),
  ply: v => Math.round(v) <= 1 && `Playing it once ${NOTHING}`,
  step: v => v <= 0 && 'Zero or less makes no sound',
  shift: v => v === 0 && `Shifting by 0 ${NOTHING}`,
  toward: v => (v <= 0 ? `An amount of 0 ${NOTHING}` : v >= 1 && 'An amount of 1 or more plays only the other pattern'),
  tilt: v => v === 0 && `A tilt of 0 ${NOTHING}`,
  density: v => v === 0 && `A density of 0 ${NOTHING}`,
  prob: v => (v >= 1 ? `A chance of 1 or more ${NOTHING}` : v <= 0 && 'A chance of 0 makes no sound'),
  swing: v => v <= 0 && `An amount of 0 or less ${NOTHING}`,
  chord: v => Math.round(v) <= 1 && `A single note ${NOTHING}`,
  every: v => Math.round(v) <= 1 && '1 or less applies to every bar. Use 2 or more',
  maybe: v => (v <= 0 ? `A chance of 0 ${NOTHING}` : v >= 1 && 'A chance of 1 or more applies to every note'),
  add: v => v === 0 && `Adding 0 ${NOTHING}`,
  oct: v => v === 0 && `Moving by 0 ${NOTHING}`,
  semi: v => v === 0 && `Moving by 0 ${NOTHING}`,
  gain: v => v <= 0 && 'The volume is 0, so it is silent',
  level: v => v <= 0 && 'The volume is 0, so it is silent',
};
const RANGE = { pan: [-1, 1], tilt: [-1, 1], density: [-1, 1], res: [0, 1], crush: [0, 1] };

/** 定義の中の、使われていない引数や名前。names に、式に出てきた名前を集めて返す */
function lintDefs(statements, warn, used) {
  for (const st of statements)
    if (['synth', 'fn', 'fx'].includes(st.type)) {
      const names = namesIn(st.body);
      for (const p of st.params)
        if (!names.has(p.name)) warn(`The argument ${p.name} is never used in the expression`, p.from, p.to);
      for (const b of st.body.binds ?? [])
        if (!names.has(b.name)) warn(`"${b.name}" is never used after it is computed`, b.from, b.to);
      if (st.type === 'fx' && !names.has('in'))
        warn('There is no in here, so the incoming sound is thrown away', st.nameFrom, st.nameTo);
      for (const n of names) if (n !== st.name) used.add(`fn ${n}`);
    }
}
/** 取り込んだのに使っていないものと、自分の定義に隠れているもの */
function lintImports(statements, warn, used) {
  const own = new Set(statements.filter(s => s.body && s.name).map(s => `${s.type} ${s.name}`));
  for (const st of statements)
    if (st.type === 'import' && st.gives?.length) {
      const live = g => used.has(`${g.kind} ${g.name}`) && !own.has(`${g.kind} ${g.name}`);
      if (!st.gives.some(live)) {
        warn(`Nothing from ${st.path} is used in this file`, st.from, st.pathTo);
        continue;
      }
      if (st.names)
        for (const n of st.names) {
          const mine = st.gives.filter(g => g.name === n.v);
          if (!mine.some(live))
            warn(
              mine.some(g => own.has(`${g.kind} ${g.name}`))
                ? `"${n.v}" is also defined in this file, so the one from ${st.path} is not used`
                : `${n.v} is not used in this file`,
              n.from,
              n.to,
            );
        }
    }
}
/** 同じものを二度書いたとき、先のほうは使われない */
function lintTwice(statements, warn) {
  const label = {
    set: s => s.key,
    synth: s => `synth ${s.name}`,
    fn: s => `fn ${s.name}`,
    fx: s => `fx ${s.name}`,
    scene: s => `scene ${s.name}`,
    song: () => 'song',
  };
  const last = new Map();
  for (const s of statements)
    if (label[s.type]) {
      const k = label[s.type](s);
      const was = last.get(k);
      if (was)
        warn(`A later line also has "${k}", so this one is not used`, was.from, was.nameTo ?? was.from + k.length);
      last.set(k, s);
    }
}

/** main 以外のファイル。どこからも使われていない定義は、置いてあるだけかもしれないので知らせない */
export function lintModule({ statements, errors }) {
  const out = [];
  const warn = (message, from, to) => out.push({ message, from, to: Math.max(to, from + 1) });
  const used = new Set();
  lintTwice(statements, warn);
  lintDefs(statements, warn, used);
  if (!errors.length) lintImports(statements, warn, used);
  return out.sort((a, b) => a.from - b.from);
}

/** @returns {{ message: string, from: number, to: number }[]} */
export function lint({ statements, program: pg, errors }) {
  const out = [];
  const warn = (message, from, to) => out.push({ message, from, to: Math.max(to, from + 1) });
  const of = t => statements.filter(s => s.type === t);
  const clean = !errors.length;
  const tracks = of('track').filter(t => pg.tracks.has(t.name) && !pg.tracks.get(t.name).stale);
  const used = new Set();

  for (const st of tracks) lintTrack(st, pg, warn, used);

  lintTwice(statements, warn);
  lintDefs(statements, warn, used);

  /* 場面と曲 */
  const song = of('song').at(-1);
  const played = new Set(song?.body.items.map(i => i.node.v));
  for (const st of of('scene')) {
    if (!song) warn('There is no song line, so scenes are not used (every track plays)', st.from, st.nameTo);
    else if (!played.has(st.name))
      warn(`song does not include "${st.name}", so this scene is not used`, st.nameFrom, st.nameTo);
    const set = new Set();
    for (const it of st.items) {
      const had = set.has(it.v);
      if (it.v === 'all') for (const t of tracks) it.neg ? set.delete(t.name) : set.add(t.name);
      else if (it.neg) {
        if (!had && clean) warn(`${it.v} is not in this scene yet, so there is nothing to remove`, it.from - 1, it.to);
        set.delete(it.v);
      } else set.add(it.v);
    }
  }
  if (pg.song && clean)
    for (const st of tracks) {
      const t = pg.tracks.get(st.name);
      if (!t.bus && !t.mute && ![...played].some(n => pg.scenes.get(n)?.has(st.name)))
        warn('Not in any scene of the song, so it never plays', st.nameFrom, st.nameFrom + st.name.length);
    }

  /* どこからも使われていないもの。誤りのある行が使っているかもしれないので、誤りがないときだけ */
  if (clean) {
    lintImports(statements, warn, used);
    for (const t of ['synth', 'fn', 'fx'])
      for (const st of of(t))
        if (!used.has(`${t} ${st.name}`)) warn(`${t} ${st.name} is not used anywhere`, st.nameFrom, st.nameTo);
    for (const st of of('set'))
      if ((st.key === 'echo' || st.key === 'room') && !used.has(`param ${st.key}`))
        warn(
          `No track sends to it with | ${st.key} 0.3, so this setting has no effect`,
          st.from,
          st.from + st.key.length,
        );
    for (const st of tracks)
      if (
        pg.tracks.get(st.name).bus &&
        ![...pg.tracks.values()].some(t => t.route.to?.to === st.name || t.route.sends.some(s => s.to === st.name))
      )
        warn(
          `Nothing is sent to this bus. Add | send ${st.name} 0.3 to a track`,
          st.nameFrom,
          st.nameFrom + st.name.length,
        );
  }
  return out.sort((a, b) => a.from - b.from);
}

function lintTrack(st, pg, warn, used) {
  const track = pg.tracks.get(st.name);
  const all = flat(st.stages);
  const at = [st.nameFrom, st.nameFrom + st.name.length];
  const words = leaves(st.head).filter(l => l.k === 'word');
  for (const w of words) used.add(`synth ${w.v}`);
  for (const [s] of all) used.add(`${kindOf(s.name, pg)} ${s.name}`);
  let silent = false;
  /* toward の中の、もう一つの並びが使うもの */
  const inside = stages => {
    for (const [s] of flat(stages))
      for (const a of s.args)
        if (a.k === 'part') {
          for (const l of leaves(a.head)) if (l.k === 'word') used.add(`synth ${l.v}`);
          for (const [t] of flat(a.stages)) used.add(`${kindOf(t.name, pg)} ${t.name}`);
          inside(a.stages);
        }
  };
  inside(st.stages);

  for (const [s] of all) {
    const value = fixed(s.args[0]);
    const said = value !== undefined && Object.hasOwn(CONSTANT, s.name) && CONSTANT[s.name](value);
    if (said) {
      warn(said, s.from, s.to);
      silent ||= /makes no sound/.test(said);
    }
    if (kindOf(s.name, pg) === 'fx' && value === 0) warn('The mix is 0, so the fx cannot be heard', s.from, s.to);
    if (s.name === 'send' && fixed(s.args[1]) === 0) warn('The amount is 0, so nothing reaches the bus', s.from, s.to);
    if (s.name === 'duck' && s.args[1]?.v === 0) warn(`A depth of 0 ${NOTHING}`, s.from, s.to);
    if ((s.name === 'every' || s.name === 'maybe') && s.args[1]?.stages.length === 0)
      warn('There is no transform inside ( ), so nothing changes', s.from, s.to);
    if (Object.hasOwn(RANGE, s.name)) {
      const [lo, hi] = RANGE[s.name];
      for (const l of leaves(s.args[0]))
        if (l.k === 'num' && (l.v < lo || l.v > hi))
          warn(`${s.name} goes from ${lo} to ${hi}. ${l.v} is the same as ${l.v < lo ? lo : hi}`, l.from, l.to);
    }
    if (s.name === 'lpf' || s.name === 'hpf')
      for (const l of leaves(s.args[0]))
        if (l.k === 'num' && l.v < 20)
          warn(
            `${s.name} is in Hz. At ${l.v} ${s.name === 'lpf' ? 'almost nothing is left' : 'nothing is removed'}`,
            l.from,
            l.to,
          );
    if (s.name === 'beat')
      for (const l of leaves(s.args[0]))
        if (l.k === 'num' && l.v === 0) warn('In beat, 0 is a hit too. Write "." for a rest', l.from, l.to);
    if (s.name === 'chop' && fixed(s.args[0]) !== undefined) {
      const n = Math.round(fixed(s.args[0]));
      const order = s.args[1].k === 'seq' ? s.args[1].items : [];
      if (order.length === n && order.every((o, i) => o.w === 1 && o.node.k === 'num' && o.node.v === i))
        warn(`Playing the slices in their own order ${NOTHING}`, s.from, s.to);
      for (const l of leaves(s.args[1]))
        if (l.k === 'num' && (l.v < 0 || l.v >= n))
          warn(
            `chop ${n} has slices 0 to ${n - 1}. ${l.v} wraps around to ${((Math.round(l.v) % n) + n) % n}`,
            l.from,
            l.to,
          );
    }
    if (s.name === 'send' || s.name === 'to')
      if (pg.tracks.get(s.args[0].v)?.mute)
        warn(
          `The bus ${s.args[0].v} is muted, so ${s.name === 'to' ? 'this track is silent' : 'what you send is silent'}`,
          s.from,
          s.to,
        );
  }
  if (track.bus) return;

  const sounds = soundsOf(st, pg);
  const defs = [...sounds].map(n => pg.synths.get(n)).filter(Boolean);
  const list = [...sounds].join(', ');

  /* 後ろの指定に置き換えられる音色とパラメータ */
  const top = all.findLastIndex(([s, d]) => d === 0 && kindOf(s.name, pg) === 'synth');
  if (top >= 0) {
    const by = all[top][0].name;
    for (const w of words) warn(`Replaced by | ${by} later in the line, so ${w.v} never plays`, w.from, w.to);
    for (const [s] of all.slice(0, top))
      if (kindOf(s.name, pg) === 'synth')
        warn(`Replaced by | ${by} later in the line, so ${s.name} never plays`, s.from, s.nameTo);
  }
  const sets = all.flatMap(([s, d], i) => {
    const kind = kindOf(s.name, pg);
    if (kind === 'param') return [{ name: s.name, d, by: s.name, from: s.from, to: s.to }];
    if (s.name === 'jux') return [{ name: 'pan', d, by: 'jux' }];
    return kind === 'synth' && i >= top
      ? s.named.map(a => ({
          name: a.name,
          d,
          by: `${s.name} ${a.name}=`,
          from: a.from,
          to: a.node.to ?? leaves(a.node).at(-1)?.to ?? a.to,
        }))
      : [];
  });
  sets.forEach((s, i) => {
    const next = s.from !== undefined && sets.slice(i + 1).find(n => n.d === 0 && n.name === s.name);
    if (next)
      warn(
        next.by === 'jux'
          ? 'jux sets the stereo position itself, so this pan has no effect'
          : `Overridden by ${next.by} later in the line, so this has no effect`,
        s.from,
        s.to,
      );
  });

  /* 選んだ音色では効かないもの */
  for (const s of sets)
    if (
      s.from !== undefined &&
      !COMMON.includes(s.name) &&
      defs.length &&
      !defs.some(d => d.params.some(p => p.name === s.name))
    ) {
      const own = [...new Set(defs.flatMap(d => d.params.map(p => p.name)))];
      warn(
        `${list} has no argument ${s.name}, so this has no effect${own.length ? `. Available: ${own.join(' ')}` : ''}`,
        s.from,
        s.to,
      );
    }
  const res = all.find(([s]) => s.name === 'res')?.[0];
  if (res && !all.some(([s]) => s.name === 'lpf'))
    warn('res shapes the lpf, so it has no effect without one', res.from, res.to);
  if (defs.length && !defs.some(usesPitch)) {
    for (const [s] of all)
      if (['add', 'oct', 'semi', 'scale', 'glide', 'chord'].includes(s.name))
        warn(
          `${list} ignores pitch, so ${s.name === 'chord' ? 'this only stacks the same sound' : `${s.name} has no effect`}`,
          s.from,
          s.to,
        );
    const pitches = leaves(st.head).filter(l => l.k === 'num' || l.k === 'note');
    if (new Set(pitches.map(l => `${l.k}${l.v}`)).size > 1)
      warn(
        `${list} ignores pitch, so every number sounds the same. Write "." for a rest`,
        pitches[0].from,
        pitches.at(-1).to,
      );
  }

  /* 一度も鳴らないトラック */
  if (silent) return;
  const chance = n => n && (n.k === 'prob' || n.k === 'pick' || [n.body, n.node, ...(n.items ?? [])].some(chance));
  if (!leaves(st.head).length) return warn('No pattern, so nothing plays. Write x..x or 0 2 4 after the ":"', ...at);
  if (chance(st.head) || all.some(([s]) => s.name === 'prob')) return; // たまにしか鳴らないのは意図どおり
  for (let c = 0; c < BARS; c++) if (track.pattern.onsets(F(c), F(c + 1)).length) return;
  warn(`Never plays once in ${BARS} bars`, ...at);
}
