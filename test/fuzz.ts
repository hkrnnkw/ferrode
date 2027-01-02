// でたらめな入力を作って試すテストの共通部分。落ちたら、fast-check が同じ所で落ちる短い入力まで縮めて見せる
import * as fc from 'fast-check';

/** 部品を min〜max 個、sep でつないだ文字 */
export const makeText = (bits: string[], min: number, max: number, sep: fc.Arbitrary<string> = fc.constant(' ')) =>
  fc
    .tuple(fc.array(fc.constantFrom(...bits), { minLength: min, maxLength: max, size: 'max' }), sep)
    .map(([list, s]) => list.join(s));
/** 詰めて書くか、空けて書くか */
export const gap = fc.constantFrom(' ', '');
/** 続けて書き換えていく文字。前の結果を引き継ぐ所を試す */
export const makeEdits = (source: fc.Arbitrary<string>) =>
  fc.array(source, { minLength: 1, maxLength: 8, size: 'max' });

/**
 * runs 回試す。ふだんは毎回同じ入力で、結果が変わらない。
 * FUZZ=10 pnpm test のようにすると、毎回違う入力を 10 倍の回数で試す
 */
export function holds<T>(runs: number, input: fc.Arbitrary<T>, check: (input: T) => void): Promise<void> {
  const times = Number(process.env.FUZZ ?? 0);
  return fc.assert(fc.property(input, check), times ? { numRuns: runs * times } : { numRuns: runs, seed: 11 });
}
