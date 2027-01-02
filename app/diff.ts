// 二つの文字の違い

/** a と b の頭で、同じ文字が続く長さ */
function countSameHead(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return n;
}
/** a と b の終わりで、同じ文字が続く長さ。most まで */
function countSameTail(a: string, b: string, most: number): number {
  for (let i = 0; i < most; i++) if (a[a.length - 1 - i] !== b[b.length - 1 - i]) return i;
  return most;
}
/** old の from から to までを put に替えると next になる。違う所を、できるだけ狭く取る */
export function findDifference(old: string, next: string): { from: number; to: number; put: string } {
  const from = countSameHead(old, next);
  const tail = countSameTail(old, next, Math.min(old.length, next.length) - from);
  return { from, to: old.length - tail, put: next.slice(from, next.length - tail) };
}
