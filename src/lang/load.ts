// 1 小節を鳴らすのにどれだけの計算が要るか。多すぎる小節は、計算し終える前に見分ける

import { type Fraction, ONE } from '../core/fraction.ts';
import { meter } from '../core/meter.ts';
import * as P from '../core/pattern.ts';
import type { Tone } from './build.ts';
import type { Track } from './program.ts';
import { sumTiltAt } from './route.ts';

/** 1 トラックが 1 小節に鳴らせる音の数 */
export const MOST = 4096;
/**
 * 1 トラックの 1 小節で、音を並べるのに使ってよい計算の量。音に付いた動く値を求めるのにも、別に同じだけ使える。
 * MOST まで鳴らしても、変換を何十もつなげなければ届かない
 */
export const WORK = 1 << 18;
/** 全部のトラックに等分する量。余分に要るトラックのために、同じだけをもう一つ用意する */
export const WHOLE = 1 << 20;

/**
 * 何本かで計算の量を分け合う。等分した分は、ほかがどれだけ使っても残っている。
 * それを超える分だけを、残りから早いもの順に使う。だから、重い一本のせいで軽い一本が止まることはない
 */
export class Pool {
  private readonly own: number;
  private spare = WHOLE;
  constructor(sharers: number) {
    this.own = WHOLE / Math.max(1, sharers);
  }
  /** 一本の分の work を行う。量が足りなければ、そこで止めて false */
  run(work: () => void): boolean {
    return meter.runWithin(this.own + this.spare, work, used => {
      this.spare -= Math.max(0, used - this.own);
    });
  }
}

/** 鳴らせない訳。音が多すぎるか、音に付いた値が細かく動きすぎる */
export type Full = 'notes' | 'values';
interface Weight {
  /** 音の数。数えきれなければ Infinity */
  notes: number;
  full: Full | null;
}

/** 調べた結果と、それに使った量。途中で量が尽きたものは weight がなく、cost は「少なくともこれだけは要る」量 */
type Known = { cost: number; weight: Weight | null };
const seen = new WeakMap<P.Pattern<Tone>, Map<string, Known>>();
/**
 * track が小節 c で鳴らす音を、値の計算まで含めて調べる。
 * 一度調べた小節でも同じ量を使ったことにするので、調べた順番では結果が変わらない
 */
export function weigh({ pattern, route }: Pick<Track, 'pattern' | 'route'>, c: Fraction): Weight {
  const known = seen.get(pattern) ?? new Map<string, Known>();
  seen.set(pattern, known);
  const was = known.get(String(c));
  if (was && (was.weight || was.cost > meter.left)) {
    meter.spend(was.cost);
    if (was.weight) return was.weight;
  }
  if (known.size > 256) known.clear();
  const room = meter.left;
  const costs: number[] = [];
  const runStage = (work: () => void) => meter.runWithin(WORK, work, used => costs.push(used));
  const found: P.Note<Tone>[][] = [];
  const few = runStage(() => found.push(pattern.queryOnsets(c, c.add(ONE)))) && found[0].length <= MOST;
  const calm =
    few &&
    runStage(() => {
      for (const { v, w } of found[0]) {
        for (const { arg, b, e } of Object.values(v.p ?? {})) P.sampleCurve(arg, b, e);
        sumTiltAt(route, w.b);
      }
    });
  if (meter.dry) {
    known.set(String(c), { cost: room + 1, weight: null });
    meter.spend(1); // 外側の量が尽きた。ここで止まる
  }
  const weight: Weight = { notes: few ? found[0].length : Infinity, full: !few ? 'notes' : calm ? null : 'values' };
  known.set(String(c), { cost: costs.reduce((a, b) => a + b, 0), weight });
  return weight;
}
