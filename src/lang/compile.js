// 構文木を、時間について問い合わせのできる Program に変える。

import { F, Fraction } from '../core/fraction.js';
import * as P from '../core/pattern.js';
import { parse, LangError, STAGES, suggest } from './parser.js';
import { digest } from './resolve.js';
import { BUILTIN, define, defineSynth, link, NONE, PARAMS, pointOut, reached } from './modules.js';
export { PARAMS };

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
  minorpenta: [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
  whole: [0, 2, 4, 6, 8, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  // 日本の音階
  yo: [0, 2, 5, 7, 9],
  miyako: [0, 1, 5, 7, 8],
  ritsu: [0, 2, 5, 7, 9],
  ryukyu: [0, 4, 5, 7, 11],
  hirajoshi: [0, 2, 3, 7, 8],
  iwato: [0, 1, 5, 6, 10],
};

export const parseScale = (root, mode) => {
  const m = /^([a-g])([#b]?)$/i.exec(root.v);
  if (!m)
    throw new LangError(`"${root.v}" is not a root note. Use c d e f g a b, with # or b if needed`, root.from, root.to);
  const name = mode?.v ?? 'major';
  if (!Object.hasOwn(SCALES, name))
    throw new LangError(
      `No scale named "${name}"${suggest(name, Object.keys(SCALES)) || `. Available: ${Object.keys(SCALES).join(' ')}`}`,
      mode.from,
      mode.to,
    );
  const pc =
    { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return { root: pc > 6 ? 48 + pc : 60 + pc, steps: SCALES[name], name: `${root.v} ${name}` };
};

/** 音階の度数(0 = 主音)を MIDI ノート番号へ */
export function degreeToMidi(deg, { root, steps }) {
  const lo = Math.floor(deg);
  const n = steps.length;
  const at = d => root + 12 * Math.floor(d / n) + steps[((d % n) + n) % n];
  return at(lo) + (at(lo + 1) - at(lo)) * (deg - lo);
}
const pitchOf = c => (c.note ?? 60) + (c.deg ?? 0) * 2 + (c.semi ?? 0) + 12 * (c.oct ?? 0);

const SIGNAL = {
  sine: t => 0.5 + 0.5 * Math.sin(2 * Math.PI * t),
  tri: t => 1 - Math.abs(2 * (t - Math.floor(t)) - 1),
  saw: t => t - Math.floor(t),
  square: t => (t - Math.floor(t) < 0.5 ? 1 : 0),
};

/** 定義に失敗した音色を「存在しない」と言うと、直す場所を見誤らせる */
const brokenSynth = (n, cx) => {
  if (cx.broken.has(`synth ${n.v}`))
    throw new LangError(`The definition of sound "${n.v}" has an error, so it cannot be used`, n.from, n.to);
};

/* ---------- パターンの組み立て ---------- */

/** mode: 'head' は音の並び、'num' は数の並び、'beat' はリズム */
function build(node, mode, cx) {
  const go = n => build(n, mode, cx);
  const num = n => (n.k === 'num' ? n.v : build(n, 'num', cx));
  switch (node.k) {
    case 'rest':
      return P.silence;
    case 'num':
      return P.pure(mode === 'head' ? { deg: node.v } : node.v, [node.from, node.to]);
    case 'hit':
      if (mode === 'num') throw new LangError('A number goes here', node.from, node.to);
      return P.pure(mode === 'head' ? { deg: 0, vel: node.v } : node.v, [node.from, node.to]);
    case 'note':
      if (mode !== 'head')
        throw new LangError('A number goes here (note names only work in melody patterns)', node.from, node.to);
      return P.pure({ note: node.v }, [node.from, node.to]);
    case 'word': {
      if (node.v === 'in') throw new LangError('"in" stands alone, to make a bus: name: in | hall', node.from, node.to);
      if (mode !== 'head') throw new LangError(`A number goes here ("${node.v}" does not work)`, node.from, node.to);
      if (!cx.synths.has(node.v)) brokenSynth(node, cx);
      if (!cx.synths.has(node.v))
        throw new LangError(
          `No sound named "${node.v}"${/^[a-g][#b]?$/.test(node.v) ? `. For a note, add the octave: ${node.v}4` : suggest(node.v, cx.synths.keys())}`,
          node.from,
          node.to,
        );
      return P.pure({ sound: node.v, deg: 0 }, [node.from, node.to]);
    }
    case 'signal': {
      const [lo = 0, hi = 1, bars = 1] = node.args;
      const seed = cx.seed();
      if (!(bars > 0)) throw new LangError('The number of bars must be positive', node.from, node.to);
      const f =
        node.v === 'rand'
          ? t => P.hash(t, seed)
          : node.v === 'perlin'
            ? t => {
                const i = Math.floor(t);
                const x = t - i;
                const s = x * x * (3 - 2 * x);
                return P.hash(i, seed) * (1 - s) + P.hash(i + 1, seed) * s;
              }
            : SIGNAL[node.v];
      return P.signal(t => {
        const v = lo + (hi - lo) * f(t / bars);
        return mode === 'head' ? { deg: Math.round(v) } : v;
      });
    }
    case 'seq':
      return P.seq(node.items.map(i => [go(i.node), i.w]));
    case 'stack':
      return P.stack(node.items.map(go));
    case 'group':
      return go(node.body);
    case 'alt': {
      const one = s => P.alternate(s.items.map(i => [go(i.node), i.w]));
      return node.body.k === 'stack' ? P.stack(node.body.items.map(one)) : one(node.body);
    }
    case 'pick': {
      if (node.body.k === 'stack') throw new LangError('"," does not work inside { }', node.from, node.to);
      return P.pick(
        node.body.items.map(i => go(i.node)),
        cx.seed(),
      );
    }
    case 'fast': {
      const p = go(node.node);
      return P.perCycle([num(node.arg)], k => P.fast(k, p));
    }
    case 'slow': {
      const p = go(node.node);
      return P.perCycle([num(node.arg)], k => P.slow(k, p));
    }
    case 'prob':
      return P.prob(node.x, go(node.node), cx.seed());
    case 'euclid': {
      const p = go(node.node);
      const args = node.args.map(num);
      return P.perCycle(args, (k, n, r = 0) => P.seq(P.euclid(k, n, r).map(on => [on ? p : P.silence, 1])));
    }
  }
  throw new Error(`Unsupported syntax: ${node.k}`);
}

/** 音の始まりで引数を調べて f を適用する。引数が和音なら音も和音になる */
const withValue = (p, arg, f) =>
  new P.Pattern(
    (b, e) =>
      p.query(b, e).flatMap(ev => {
        const vs = arg.at(ev.w ? ev.w.b : ev.b);
        return vs.map(x => ({ ...ev, v: f(ev.v, x.v), loc: [...ev.loc, ...x.loc] }));
      }),
    p.steps,
  );

/** 音の長さにわたる引数の動きを、鳴らす直前に調べるよう覚えておく */
const withParam = (p, name, arg) =>
  p.map((c, ev) => (ev.w ? { ...c, p: { ...c.p, [name]: { arg, b: ev.w.b, e: ev.w.e } } } : c));

/** 音を切り取ったら、引数の動きも同じ所だけを読む */
const cutParams = (c, f, t) =>
  c.p
    ? {
        ...c,
        p: Object.fromEntries(
          Object.entries(c.p).map(([k, { arg, b, e }]) => [
            k,
            { arg, b: b.add(e.sub(b).mul(f)), e: b.add(e.sub(b).mul(t)) },
          ]),
        ),
      }
    : c;

/** 音を別の場所で打ち直すときに、引数の動きもそこから読む */
const moveParams = (c, b, e) =>
  c.p ? { ...c, p: Object.fromEntries(Object.entries(c.p).map(([k, { arg }]) => [k, { arg, b, e }])) } : c;

/** トラック全体にかかる値。動かないなら数、動くならパターン */
function control(node, cx) {
  const only = node.k === 'seq' && node.items.length === 1 ? node.items[0].node : node;
  return only.k === 'num' ? only.v : build(node, 'num', cx);
}

/** fx・send・to・level・duck。音の並びではなく、トラックの通り道を変える。当てはまらなければ false */
function applyRoute(st, cx, top) {
  const { name, args } = st;
  const { route } = cx;
  const isFx = !Object.hasOwn(STAGES, name) && !cx.params.has(name) && cx.fx.has(name);
  if (!isFx && !['send', 'to', 'level', 'duck', 'tilt'].includes(name)) return false;
  if (!top) throw new LangError(`${name} only works directly on a track`, st.from, st.to);
  const target = a => {
    if (!cx.trackNames.has(a.v))
      throw new LangError(`No track named "${a.v}"${suggest(a.v, cx.trackNames)}`, a.from, a.to);
    return a.v;
  };
  const bus = a => {
    if (!cx.buses.has(target(a)))
      throw new LangError(`"${a.v}" is not a bus. Make one with ${a.v}: in | …`, a.from, a.to);
    if (a.v === cx.name) throw new LangError('A track cannot send to itself', a.from, a.to);
    return a.v;
  };
  if (isFx) {
    const def = cx.fx.get(name);
    if (def.broken)
      throw new LangError(`The definition of fx "${name}" has an error, so it cannot be used`, st.from, st.nameTo);
    const params = Object.fromEntries(def.params.map(p => [p.name, p.value]));
    for (const a of st.named) {
      if (!Object.hasOwn(params, a.name))
        throw new LangError(
          `fx "${name}" has no argument ${a.name}${suggest(a.name, Object.keys(params)) || (def.params.length ? `. Available: ${Object.keys(params).join(' ')}` : '')}`,
          a.from,
          a.to,
        );
      params[a.name] = control(a.node, cx);
    }
    const n = route.fx.filter(f => f.def.name === name).length;
    route.fx.push({ key: `${name}#${n}`, def, mix: args[0]?.items.length ? control(args[0], cx) : 1, params });
  } else if (name === 'tilt')
    route.fx.push({
      key: `tilt#${route.fx.filter(f => f.def === TILT).length}`,
      def: TILT,
      mix: 1,
      params: { amount: control(args[0], cx) },
    });
  else if (name === 'send') {
    const to = bus(args[0]);
    if (route.sends.some(s => s.to === to)) throw new LangError(`Already sending to ${to}`, st.from, st.to);
    route.sends.push({ to, amount: args[1]?.items.length ? control(args[1], cx) : 1, at: args[0] });
  } else if (name === 'to') route.to = { to: bus(args[0]), at: args[0] };
  else if (name === 'level') route.level = control(args[0], cx);
  else {
    const bad = args.slice(1).find(a => a.k !== 'num');
    if (bad) throw new LangError('The depth and time of duck must be numbers', bad.from, bad.to);
    if (cx.buses.has(target(args[0])))
      throw new LangError('duck needs a track that plays sound', args[0].from, args[0].to);
    route.duck = {
      by: args[0].v,
      depth: Math.min(1, Math.max(0, args[1]?.v ?? 0.8)),
      time: Math.max(0.01, args[2]?.v ?? 0.3),
    };
  }
  return true;
}

function applyStages(p, stages, cx, top) {
  for (const st of stages) {
    const { name, args } = st;
    if (applyRoute(st, cx, top)) continue;
    if (cx.buses.has(cx.name))
      throw new LangError(
        `A bus (a track that starts with in) only takes fx, level, duck, send and to${suggest(name, cx.fx.keys())}`,
        st.from,
        st.nameTo,
      );
    const n = i => (args[i] === undefined ? undefined : args[i].k === 'num' ? args[i].v : build(args[i], 'num', cx));
    const chain = (i, from = p) => applyStages(from, args[i].stages, cx, false);
    const src = p;
    const conv = (as, f) => P.perCycle(as, f);
    if (Object.hasOwn(STAGES, name)) {
      switch (name) {
        case 'fast':
          p = conv([n(0)], k => P.fast(k, src));
          break;
        case 'slow':
          p = conv([n(0)], k => P.slow(k, src));
          break;
        case 'rev':
          p = P.rev(src);
          break;
        case 'ply':
          p = conv([n(0)], k => P.ply(k, src));
          break;
        case 'step':
          p = conv([n(0)], k => P.fast(F(k).div(F(src.steps)), src));
          break;
        case 'shift':
          p = conv([n(0)], k => P.shift(k, src));
          break;
        case 'prob': {
          const s = cx.seed();
          p = conv([n(0)], k => P.prob(k, src, s));
          break;
        }
        case 'swing':
          p = conv([n(0), n(1) ?? 16], (a, d) => P.swing(a, d, src));
          break;
        case 'chop': {
          const order = build(args[1], 'num', cx);
          p = conv([n(0)], k => P.chop(k, order, src, cutParams));
          break;
        }
        case 'chord':
          p = conv([n(0)], k =>
            P.stack(
              Array.from({ length: Math.max(1, Math.min(8, Math.round(k))) }, (_, i) =>
                src.map(c =>
                  c.note != null
                    ? { ...c, semi: (c.semi ?? 0) + [0, 4, 7, 11, 14, 17, 21, 24][i] }
                    : { ...c, deg: (c.deg ?? 0) + i * 2 },
                ),
              ),
            ),
          );
          break;
        case 'arp': {
          const word = args.find(a => a.k === 'word');
          const rate = args.find(a => a.k !== 'word');
          const mode = word?.v ?? 'up';
          const modes = ['up', 'down', 'updown', 'random'];
          if (!modes.includes(mode))
            throw new LangError(`The arp order is one of ${modes.join(' / ')}`, word.from, word.to);
          p = conv([rate ? (rate.k === 'num' ? rate.v : build(rate, 'num', cx)) : 0], r =>
            P.arp(mode, r, src, pitchOf),
          );
          break;
        }
        case 'every': {
          const q = chain(1);
          p = conv([n(0)], k => P.every(k, src, q));
          break;
        }
        case 'maybe': {
          const [rest, some] = P.divide(n(0), src, cx.seed());
          p = P.stack([rest, chain(1, some)]);
          break;
        }
        case 'off': {
          const q = chain(1);
          p = P.stack([src, conv([n(0)], k => P.shift(k, q))]);
          break;
        }
        case 'jux': {
          const pan = v => P.pure(v);
          p = P.stack([withParam(src, 'pan', pan(-0.7)), withParam(chain(0), 'pan', pan(0.7))]);
          break;
        }
        case 'toward': {
          // 中の並びの乱数は、その行だけを書いたときと同じになるように、始めから数える
          let k = seedOf(cx.name);
          const own = { ...cx, seed: () => k++ };
          p = P.toward(n(0), src, applyStages(build(args[1].head, 'head', own), args[1].stages, own, false));
          break;
        }
        case 'density':
          p = P.density(n(0), src, cutParams, moveParams);
          break;
        case 'beat':
          p = P.structure(build(args[0], 'beat', cx), src, (c, v) => ({
            ...c,
            vel: (c.vel ?? 1) * (v > 0 && v !== 1 ? v : 1),
          }));
          break;
        case 'mask':
          p = P.mask(build(args[0], 'beat', cx), src, v => v > 0);
          break;
        case 'add':
          p = withValue(src, build(args[0], 'num', cx), (c, v) =>
            c.note != null ? { ...c, semi: (c.semi ?? 0) + v } : { ...c, deg: (c.deg ?? 0) + v },
          );
          break;
        case 'oct':
          p = withValue(src, build(args[0], 'num', cx), (c, v) => ({ ...c, oct: (c.oct ?? 0) + v }));
          break;
        case 'semi':
          p = withValue(src, build(args[0], 'num', cx), (c, v) => ({ ...c, semi: (c.semi ?? 0) + v }));
          break;
        case 'scale': {
          const s = parseScale(args[0], args[1]);
          p = src.map(c => ({ ...c, scale: s }));
          break;
        }
      }
    } else if (cx.params.has(name)) {
      if (st.named.length)
        throw new LangError(
          `${name} is a parameter, so write just the value: ${name} 0.5`,
          st.named[0].from,
          st.named[0].to,
        );
      if (!args[0]?.items.length)
        throw new LangError(`${name} needs a value, for example ${name} 0.5`, st.from, st.nameTo);
      p = withParam(src, name, build(args[0], 'num', cx));
    } else if (cx.synths.has(name)) {
      if (args[0]?.items.length)
        throw new LangError(`The sound ${name} needs named arguments, like ${name} cut=800`, args[0].from, args[0].to);
      p = src.map(c => ({ ...c, sound: name }));
      for (const a of st.named) {
        const own = cx.synths.get(name).params.map(q => q.name);
        if (!own.includes(a.name))
          throw new LangError(
            `Sound "${name}" has no argument ${a.name}${suggest(a.name, own) || `. Available: ${own.join(' ')}`}`,
            a.from,
            a.to,
          );
        p = withParam(p, a.name, build(a.node, 'num', cx));
      }
    } else {
      brokenSynth({ v: name, from: st.from, to: st.nameTo }, cx);
      throw new LangError(
        `No transform, sound, fx or parameter named "${name}"${suggest(name, [...Object.keys(STAGES), ...cx.params, ...cx.synths.keys(), ...cx.fx.keys()])}`,
        st.from,
        st.nameTo,
      );
    }
    if (p.steps !== src.steps && !['beat'].includes(name)) p = new P.Pattern(p.query, src.steps);
  }
  return p;
}

/* ---------- Program ---------- */

const seedOf = s => parseInt(digest(s), 36) % 1000003;

/** tilt の中身。暗い側は低い音だけを残し、明るい側は低音を絞って高い音を持ち上げる。明るさだけが変わるように、音量は元の音に合わせ続ける */
const TILT = defineSynth(
  parse(
    'fx tilter(amount=0) = low = max(0, 0 - amount); high = max(0, amount); x = in | lpf(18000 * pow(2, 0 - low*5)) | hpf(15 * pow(2, high*4)); y = x + (x - mem(x))*high*4; y * min(16, (smooth(abs(mono(in)), 0.12) + 0.0001) / (smooth(abs(mono(y)), 0.12) + 0.0001))',
  ).statements[0],
  BUILTIN.fns,
);
export const builtinSynths = BUILTIN.synths;
export const builtinFns = BUILTIN.fns;
export const builtinFx = BUILTIN.fx;
const CONTROL_GRID = 96; // 動く fx の値を調べる細かさ(1 小節あたり)

export class Program {
  constructor() {
    this.tempo = 120;
    this.beats = 4;
    this.scale = { root: 60, steps: SCALES.major, name: 'c major' };
    this.echo = { time: 3 / 16, feedback: 0.45 };
    this.room = 0.65;
    this.master = 0.8;
    this.tracks = new Map();
    this.synths = new Map(BUILTIN.synths);
    this.fns = new Map(BUILTIN.fns);
    this.fx = new Map(BUILTIN.fx);
    this.order = [];
    this.scenes = new Map();
    this.song = null;
    this.songBars = 0;
    this.modules = NONE;
    this.own = null;
  }
  /** 1 小節の秒数 */
  get barSec() {
    return (60 / this.tempo) * this.beats;
  }

  /** 小節 c で鳴る場面の名前。song がなければ null */
  sceneAt(c) {
    return this.song ? (this.song.at(c)[0]?.v ?? '') : null;
  }

  audible(track, c) {
    if (track.mute || (this.anySolo && !track.solo)) return false;
    const s = this.sceneAt(c);
    return s === null || (this.scenes.get(s)?.has(track.name) ?? false);
  }

  /** 範囲 [b,e) で始まる音を、鳴らせる形で返す */
  events(b, e, { all = false, curves = true } = {}) {
    const out = [];
    for (const tr of this.tracks.values()) {
      for (const ev of tr.pattern.onsets(b, e)) {
        const on = this.audible(tr, ev.w.b);
        if (!on && !all) continue;
        const x = this.finish(tr, ev, on, curves);
        if (curves) this.lift(tr, x);
        out.push(x);
      }
    }
    return out;
  }

  /** tilt の明るい側では、音色の中のフィルターも一緒に開く。閉じたままだと、持ち上げる高い音がない */
  lift(tr, x) {
    const up = tr.route.fx.reduce(
      (a, f) =>
        f.def === TILT
          ? a + (typeof f.params.amount === 'number' ? f.params.amount : (f.params.amount.at(x.cycle)[0]?.v ?? 0))
          : a,
      0,
    );
    if (!(up > 0)) return;
    const k = 2 ** (Math.min(1, up) * 2.5);
    const own = x.synth.params.find(p => p.name === 'cut')?.value;
    const open = v => Math.min(16000, v * k);
    if (own !== undefined) x.p.cut ??= own;
    for (const n of ['cut', 'lpf'])
      if (x.p[n] !== undefined) x.p[n] = typeof x.p[n] === 'number' ? open(x.p[n]) : x.p[n].map(open);
  }

  finish(tr, ev, on, curves) {
    const c = ev.v;
    const p = {};
    if (curves)
      for (const [k, { arg, b, e }] of Object.entries(c.p ?? {})) {
        const v = P.curve(arg, b, e);
        if (v !== undefined) p[k] = v;
      }
    const midi = (c.note ?? degreeToMidi(c.deg ?? 0, c.scale ?? this.scale)) + (c.semi ?? 0) + 12 * (c.oct ?? 0);
    const len = Array.isArray(p.len) ? p.len[0] : (p.len ?? 1);
    const synth = tr.synths.get(c.sound ?? 'pluck') ?? BUILTIN.synths.get('pluck');
    return {
      track: tr.name,
      on,
      cycle: ev.w.b,
      dur: Math.max(0.001, ev.w.e.sub(ev.w.b).valueOf() * Math.max(0.01, len)),
      synth,
      midi,
      freq: Math.min(18000, 440 * 2 ** ((midi - 69) / 12)),
      vel: c.vel ?? 1,
      p,
      loc: ev.loc,
    };
  }

  /** 動く値の一覧 [トラック名, 場所, 引数名, パターン] */
  get controls() {
    return (this._controls ??= [...this.tracks.values()]
      .flatMap(({ name, route }) => [
        [name, 'level', null, route.level],
        ...route.sends.map(s => [name, `send:${s.to}`, null, s.amount]),
        ...route.fx.flatMap(f => [
          [name, f.key, null, f.mix],
          ...Object.entries(f.params).map(([k, v]) => [name, f.key, k, v]),
        ]),
      ])
      .filter(c => typeof c[3] !== 'number' && !(c[1] === 'level' && this.tracks.get(c[0]).mute)));
  }

  /** 範囲 [b,e) で fx などの値が変わる時刻と値 */
  automation(b, e) {
    const out = [];
    if (!this.controls.length) return out;
    for (let k = Math.ceil(b.valueOf() * CONTROL_GRID - 1e-9); k < e.valueOf() * CONTROL_GRID - 1e-9; k++) {
      const c = F(k, CONTROL_GRID);
      const was = F(k - 1, CONTROL_GRID);
      for (const [track, slot, name, p] of this.controls) {
        const v = p.at(c)[0]?.v;
        if (v !== undefined && (k === 0 || v !== p.at(was)[0]?.v)) out.push({ cycle: c, track, slot, name, v });
      }
    }
    return out;
  }

  /** 小節 c から始めるときの、エンジンの設定一式 */
  config(c = F(0)) {
    const now = (v, d) => (typeof v === 'number' ? v : (v.at(c)[0]?.v ?? d));
    const channels = this.order
      .map(n => this.tracks.get(n))
      .map(({ name, route, mute, bus }) => ({
        name,
        to: route.to?.to ?? null,
        hush: !bus && (mute || (this.anySolo && !this.tracks.get(name).solo)),
        level: bus && mute ? 0 : now(route.level, 1),
        sends: route.sends.map(s => ({ to: s.to, amount: now(s.amount, 0) })),
        fx: route.fx.map(f => ({
          key: f.key,
          def: f.def,
          mix: now(f.mix, 1),
          params: Object.fromEntries(f.def.params.map(p => [p.name, now(f.params[p.name], p.value)])),
        })),
      }));
    const ducks = {};
    for (const t of this.tracks.values()) if (t.route.duck) ducks[t.name] = t.route.duck;
    return {
      echoTime: this.echo.time * this.barSec * (4 / this.beats),
      echoFeedback: this.echo.feedback,
      room: this.room,
      master: this.master,
      ducks,
      channels,
      bar: this.barSec,
      beat: 60 / this.tempo,
      pos: c.valueOf(),
    };
  }
}

/**
 * ソースを Program にする。誤りのある文だけは前回(prev)の内容を引き継ぐので、
 * 演奏中に書き損じても音は止まらない。
 * files は main のほかのファイル(場所 → 文字)。import されているものの誤りも errors に入り、file に場所が付く
 * @returns {{ program: Program, errors: LangError[], statements: object[], modules: Map }}
 */
export function compile(src, prev = null, files = NONE) {
  const { statements, errors } = parse(src);
  const modules = link(files, prev?.modules);
  const pg = new Program();
  const { failed, attempt, broken, params, own, fns, synths, fx } = define({
    statements,
    errors,
    prev,
    get: p => modules.get(p),
    files,
  });
  Object.assign(pg, { fns, synths, fx, params, own, modules });

  for (const st of statements.filter(s => s.type === 'set')) attempt(null, () => applySetting(pg, st));

  const tracks = statements.filter(s => s.type === 'track');
  const trackNames = new Set([...tracks.map(t => t.name), ...[...failed].filter(f => !/^(synth|fn|fx) /.test(f))]);
  const isBus = st =>
    st.head.k === 'seq' &&
    st.head.items.length === 1 &&
    st.head.items[0].node.k === 'word' &&
    st.head.items[0].node.v === 'in';
  const buses = new Set([
    ...tracks.filter(isBus).map(t => t.name),
    ...[...failed].filter(n => prev?.tracks.get(n)?.bus),
  ]);
  for (const st of tracks)
    attempt(st.name, () => {
      if (pg.tracks.has(st.name))
        throw new LangError(
          `There are two tracks named "${st.name}". Rename one of them`,
          st.nameFrom,
          st.nameFrom + st.name.length,
        );
      let k = seedOf(st.name);
      const cx = {
        broken,
        synths: pg.synths,
        params,
        trackNames,
        buses,
        fx: pg.fx,
        name: st.name,
        seed: () => k++,
        route: { fx: [], sends: [], to: null, level: 1, duck: null },
      };
      const bus = isBus(st);
      if (bus && st.solo)
        throw new LangError('A bus cannot be soloed. Put ! on the tracks that feed it', st.from, st.nameFrom);
      const pattern = applyStages(bus ? P.silence : build(st.head, 'head', cx), st.stages, cx, true);
      pg.tracks.set(st.name, {
        name: st.name,
        pattern,
        mute: st.mute,
        solo: st.solo,
        bus,
        route: cx.route,
        synths: pg.synths,
        stale: false,
      });
    });
  for (const name of failed) {
    const old = prev?.tracks.get(name);
    if (old && !pg.tracks.has(name)) pg.tracks.set(name, { ...old, stale: true });
  }
  // 画面の並びが書き損じで入れ替わらないよう、ソースの順にそろえる
  const order = new Map([
    ...errors.filter(e => e.owner).map(e => [e.owner, e.from]),
    ...tracks.map(t => [t.name, t.from]),
  ]);
  pg.tracks = new Map([...pg.tracks].sort((a, b) => order.get(a[0]) - order.get(b[0])));
  attempt(null, () => sortRoutes(pg));
  pg.anySolo = [...pg.tracks.values()].some(t => t.solo);

  for (const st of statements.filter(s => s.type === 'scene'))
    attempt(null, () => {
      const set = new Set();
      for (const it of st.items) {
        const names = it.v === 'all' ? [...trackNames] : [it.v];
        if (it.v !== 'all' && !trackNames.has(it.v))
          throw new LangError(`No track named "${it.v}"${suggest(it.v, trackNames)}`, it.from, it.to);
        if (buses.has(it.v))
          throw new LangError(
            `${it.v} is a bus, so it keeps working without being in a scene. Put - at the start of its line to stop it`,
            it.from,
            it.to,
          );
        for (const n of names) it.neg ? set.delete(n) : set.add(n);
      }
      pg.scenes.set(st.name, set);
    });
  const song = statements.filter(s => s.type === 'song').pop();
  if (song)
    attempt(null, () => {
      const items = song.body.items.map(({ node, w }) => {
        if (node.k !== 'word')
          throw new LangError(
            'song only takes scene names. Give the length in bars: intro@4',
            node.from ?? song.from,
            node.to ?? song.to,
          );
        if (!pg.scenes.has(node.v))
          throw new LangError(`No scene named "${node.v}"${suggest(node.v, pg.scenes.keys())}`, node.from, node.to);
        return [P.pure(node.v, [node.from, node.to]), w];
      });
      pg.song = P.alternate(items);
      pg.songBars = items.reduce((a, [, w]) => a + w, 0);
    });

  errors.sort((a, b) => a.from - b.from);
  pointOut(errors, modules);
  for (const p of reached(statements, modules)) errors.push(...modules.get(p).errors);
  return { program: pg, errors, statements, modules };
}

/** 送り元が送り先より前に来るよう並べる。輪になっていたら、その送りを外して知らせる */
function sortRoutes(pg) {
  const done = new Set();
  const path = [];
  const order = [];
  let error = null;
  const visit = t => {
    if (done.has(t.name)) return;
    path.push(t.name);
    const go = (link, drop) => {
      const next = link && pg.tracks.get(link.to);
      if (!next) return;
      if (path.includes(link.to)) {
        drop();
        error ??= new LangError(
          `The buses feed each other in a loop: ${[...path.slice(path.indexOf(link.to)), link.to].join(' → ')}`,
          link.at.from,
          link.at.to,
        );
      } else visit(next);
    };
    go(t.route.to, () => {
      t.route = { ...t.route, to: null };
    });
    for (const s of t.route.sends)
      go(s, () => {
        t.route = { ...t.route, sends: t.route.sends.filter(x => x !== s) };
      });
    path.pop();
    done.add(t.name);
    order.push(t.name);
  };
  for (const t of pg.tracks.values()) visit(t);
  pg.order = order.reverse();
  if (error) throw error;
}

function applySetting(pg, { key, args }) {
  const [a, b] = args;
  const num = (x, lo, hi, what) => {
    if (typeof x?.v !== 'number')
      throw new LangError(`${what} must be a number`, x?.from ?? args[0].from, x?.to ?? args[0].to);
    const v = x.v / (x.den ?? 1);
    if (!(v >= lo && v <= hi)) throw new LangError(`${what} must be between ${lo} and ${hi}`, x.from, x.to);
    return v;
  };
  if (key === 'tempo') pg.tempo = num(a, 20, 400, 'The tempo');
  else if (key === 'meter') {
    if (!a.den) throw new LangError('Write the meter as a fraction: meter 7/8', a.from, a.to);
    pg.beats = num(a, 0.0625, 8, 'The meter') * 4;
  } else if (key === 'room') pg.room = num(a, 0, 1, 'The reverb length');
  else if (key === 'master') pg.master = num(a, 0, 1.5, 'The master volume');
  else if (key === 'echo')
    pg.echo = { time: num(a, 0.001, 2, 'The echo time'), feedback: b ? num(b, 0, 0.95, 'The echo repeat') : 0.45 };
  else if (key === 'scale') pg.scale = parseScale({ ...a, v: String(a.v) }, b);
}
export { Fraction, F };
