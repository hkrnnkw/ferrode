// 1 小節に鳴らせる音の数の上限。多すぎる小節は、数え終える前に見分ける

import { type Fraction, ONE } from '../core/fraction.ts';
import { meter } from '../core/meter.ts';
import type { Pattern } from '../core/pattern.ts';
import type { Tone } from './build.ts';

/** 1 トラックが 1 小節に鳴らせる音の数 */
export const MOST = 4096;
/** 1 トラックの 1 小節を調べるのに使ってよい計算の量。MOST まで鳴らしても、変換を何十もつなげなければ届かない */
export const WORK = 1 << 18;
/** 全部のトラックを合わせて使ってよい量。曲を反映するときと、1 小節を鳴らすときの、それぞれにかかる */
export const WHOLE = 1 << 20;

const seen = new WeakMap<Pattern<Tone>, Map<string, number>>();
/** p が小節 c で鳴らす音の数。多すぎて鳴らせなければ Infinity */
export function count(p: Pattern<Tone>, c: Fraction): number {
  const known = seen.get(p) ?? new Map<string, number>();
  seen.set(p, known);
  const was = known.get(String(c));
  if (was !== undefined) return was;
  if (known.size > 64) known.clear();
  const found: number[] = [];
  meter.within(WORK, () => found.push(p.onsets(c, c.add(ONE)).length));
  const [n = Infinity] = found;
  const notes = n > MOST ? Infinity : n;
  if (!meter.dry) known.set(String(c), notes); // 外側の量が尽きて数えられなかったときは、次にまた数える
  return notes;
}
