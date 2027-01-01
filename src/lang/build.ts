// 音の並び・数の並び・リズムの構文木を、パターンに変える

import * as P from '../core/pattern.ts';
import { LangError, suggest } from './parser.ts';

const SIGNAL = {
  sine: t => 0.5 + 0.5 * Math.sin(2 * Math.PI * t),
  tri: t => 1 - Math.abs(2 * (t - Math.floor(t)) - 1),
  saw: t => t - Math.floor(t),
  square: t => (t - Math.floor(t) < 0.5 ? 1 : 0),
};

/** 定義に失敗した音色を「存在しない」と言うと、直す場所を見誤らせる */
export const brokenSynth = (n, cx) => {
  if (cx.broken.has(`synth ${n.v}`))
    throw new LangError(`The definition of sound "${n.v}" has an error, so it cannot be used`, n.from, n.to);
};

/** 音色の名前。音の並びにだけ書ける */
function sound(node, mode, cx) {
  const fail = message => {
    throw new LangError(message, node.from, node.to);
  };
  if (node.v === 'in') fail('"in" stands alone, to make a bus: name: in | hall');
  if (mode !== 'head') fail(`A number goes here ("${node.v}" does not work)`);
  if (!cx.synths.has(node.v)) {
    brokenSynth(node, cx);
    const note = /^[a-g][#b]?$/.test(node.v);
    fail(
      `No sound named "${node.v}"${note ? `. For a note, add the octave: ${node.v}4` : suggest(node.v, cx.synths.keys())}`,
    );
  }
  return P.pure({ sound: node.v, deg: 0 }, [node.from, node.to]);
}

/** 動く値。sine(最小, 最大, 小節数) など */
function moving(node, mode, cx) {
  const [lo = 0, hi = 1, bars = 1] = node.args;
  const seed = cx.seed();
  if (!(bars > 0)) throw new LangError('The number of bars must be positive', node.from, node.to);
  const f = { rand: t => P.hash(t, seed), perlin: t => drift(t, seed) }[node.v] ?? SIGNAL[node.v];
  return P.signal(t => {
    const v = lo + (hi - lo) * f(t / bars);
    return mode === 'head' ? { deg: Math.round(v) } : v;
  });
}
/** 1 ごとに決めた乱数の間を、なめらかにつなぐ */
function drift(t, seed) {
  const i = Math.floor(t);
  const x = t - i;
  const s = x * x * (3 - 2 * x);
  return P.hash(i, seed) * (1 - s) + P.hash(i + 1, seed) * s;
}

/** mode: 'head' は音の並び、'num' は数の並び、'beat' はリズム */
export function build(node, mode, cx) {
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
    case 'word':
      return sound(node, mode, cx);
    case 'signal':
      return moving(node, mode, cx);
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
