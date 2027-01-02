// 音の並び・数の並び・リズムの構文木を、パターンに変える

import type { Def } from '../dsp/protocol.ts';
import type { Scale } from './scales.ts';
import type { At, Node, Seq, Signal, Spot, Word } from './syntax.ts';
import type { Fraction } from '../core/fraction.ts';
import { meter } from '../core/meter.ts';
import * as P from '../core/pattern.ts';
import { LangError, suggest } from './parser.ts';

/** 音 1 つの中身。高さは note(MIDI)か deg(音階の度数)で決まり、semi と oct を足す */
export interface Tone {
  note?: number;
  deg?: number;
  semi?: number;
  oct?: number;
  vel?: number;
  sound?: string;
  scale?: Scale;
  /** 動く引数。b〜e の間を読む */
  p?: Record<string, { arg: P.Pattern<number>; b: Fraction; e: Fraction }>;
}

/** head は音の並び、num は数の並び、beat はリズム */
export type Mode = 'head' | 'num' | 'beat';
type Value<M extends Mode> = M extends 'head' ? Tone : number;

/** 組み立てるときに見るもの */
export interface BuildCx {
  synths: Map<string, Def>;
  /** 書いてはあるが使えない音色 */
  broken: Set<string>;
  drawSeed: () => number;
}

type Wave = (t: number) => number;
const SIGNAL: Record<string, Wave> = {
  sine: t => 0.5 + 0.5 * Math.sin(2 * Math.PI * t),
  tri: t => 1 - Math.abs(2 * (t - Math.floor(t)) - 1),
  saw: t => t - Math.floor(t),
  square: t => (t - Math.floor(t) < 0.5 ? 1 : 0),
};

/** 定義に失敗した音色を「存在しない」と言うと、直す場所を見誤らせる */
export const rejectBrokenSynth = (n: Spot, cx: BuildCx): void => {
  if (cx.broken.has(`synth ${n.v}`))
    throw new LangError(`The definition of sound "${n.v}" has an error, so it cannot be used`, n.from, n.to);
};

/** 音色の名前。音の並びにだけ書ける */
function buildSound<M extends Mode>(node: Word, mode: M, cx: BuildCx): P.Pattern<Value<M>> {
  const fail = (message: string, missing?: LangError['missing']): never => {
    throw new LangError(message, node.from, node.to, missing);
  };
  if (node.v === 'in') fail('"in" stands alone, to make a bus: name: in | hall');
  if (mode !== 'head') fail(`A number goes here ("${node.v}" does not work)`);
  if (!cx.synths.has(node.v)) {
    rejectBrokenSynth(node, cx);
    const note = /^[a-g][#b]?$/.test(node.v);
    fail(
      `No sound named "${node.v}"${note ? `. For a note, add the octave: ${node.v}4` : suggest(node.v, cx.synths.keys())}`,
      { name: node.v, kinds: ['synth', 'fx'] },
    );
  }
  return P.makePure({ sound: node.v, deg: 0 } as Value<M>, [node.from, node.to]);
}

/** 動く値。sine(最小, 最大, 小節数) など */
function buildMoving<M extends Mode>(node: Signal, mode: M, cx: BuildCx): P.Pattern<Value<M>> {
  const [lo = 0, hi = 1, bars = 1] = node.args;
  const seed = cx.drawSeed();
  if (!(bars > 0)) throw new LangError('The number of bars must be positive', node.from, node.to);
  const random: Record<string, Wave> = { rand: t => P.hash(t, seed), drift: t => wander(t, seed) };
  const f = random[node.v] ?? SIGNAL[node.v];
  return P.makeSignal(t => {
    const v = lo + (hi - lo) * f(t / bars);
    return (mode === 'head' ? { deg: Math.round(v) } : v) as Value<M>;
  });
}
/** 1 ごとに決めた乱数の間を、なめらかにつなぐ */
function wander(t: number, seed: number): number {
  const i = Math.floor(t);
  const x = t - i;
  const s = x * x * (3 - 2 * x);
  return P.hash(i, seed) * (1 - s) + P.hash(i + 1, seed) * s;
}

export function build<M extends Mode>(node: Node, mode: M, cx: BuildCx): P.Pattern<Value<M>> {
  meter.spend();
  /** 音の並びなら tone を、数の並びやリズムなら n を置く */
  const put = (tone: Tone, n: number, at: At) => P.makePure((mode === 'head' ? tone : n) as Value<M>, [at.from, at.to]);
  const go = (n: Node) => build(n, mode, cx);
  const buildNum = (n: Node) => (n.k === 'num' ? n.v : build(n, 'num', cx));
  switch (node.k) {
    case 'rest':
      return P.silence;
    case 'num':
      return put({ deg: node.v }, node.v, node);
    case 'hit':
      if (mode === 'num') throw new LangError('A number goes here', node.from, node.to);
      return put({ deg: 0, vel: node.v }, node.v, node);
    case 'note':
      if (mode !== 'head')
        throw new LangError('A number goes here (note names only work in melody patterns)', node.from, node.to);
      return put({ note: node.v }, node.v, node);
    case 'word':
      return buildSound(node, mode, cx);
    case 'signal':
      return buildMoving(node, mode, cx);
    case 'seq':
      return P.makeSequence(node.items.map(i => [go(i.node), i.w]));
    case 'stack':
      return P.stack(node.items.map(go));
    case 'group':
      return go(node.body);
    case 'alt': {
      const buildOne = (s: Seq) => P.alternate(s.items.map(i => [go(i.node), i.w]));
      return node.body.k === 'stack' ? P.stack(node.body.items.map(buildOne)) : buildOne(node.body);
    }
    case 'pick': {
      if (node.body.k === 'stack') throw new LangError('"," does not work inside { }', node.from, node.to);
      return P.pick(
        node.body.items.map(i => go(i.node)),
        cx.drawSeed(),
      );
    }
    case 'fast': {
      const p = go(node.node);
      return P.applyPerCycle([buildNum(node.arg)], k => P.speedUp(k, p));
    }
    case 'slow': {
      const p = go(node.node);
      return P.applyPerCycle([buildNum(node.arg)], k => P.slowDown(k, p));
    }
    case 'prob':
      return P.applyProb(node.x, go(node.node), cx.drawSeed());
    case 'euclid': {
      const p = go(node.node);
      const args = node.args.map(buildNum);
      const steps = node.args[1];
      if (steps.k === 'num' && steps.v > P.LONGEST)
        throw new LangError(`(hits, steps) goes up to ${P.LONGEST} steps`, steps.from, steps.to);
      return P.applyPerCycle(args, (k, n, r = 0) =>
        P.makeSequence(P.makeEuclid(k, n, r).map(on => [on ? p : P.silence, 1])),
      );
    }
  }
}
