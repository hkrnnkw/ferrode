// 案を置く場所の計算。画面には触らない。位置はすべて、中央からの px で表す

import type { Heard } from './ear.ts';

/** 舞台の寸法。R は中央の円の半径、r は案の円の半径 */
export interface Frame {
  w: number;
  h: number;
  small: boolean;
  R: number;
  r: number;
}
export type Point = [x: number, y: number];
/** [左, 上, 右, 下] */
export type Box = [left: number, top: number, right: number, bottom: number];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** 舞台の大きさから決まる寸法 */
export function frameOf(w: number, h: number): Frame {
  const small = w < 700;
  return {
    w,
    h,
    small,
    R: small ? 58 : clamp(h * 0.2, 62, 104),
    r: small ? 29 : clamp(h * 0.105, 36, 58),
  };
}

/** 円を動かせる幅と高さの半分。ここまで引くと、明るさや音の数が最大になる */
export const frameSpan = ({ w, h, R, small }: Frame): Point => [
  Math.max(40, w / 2 - R - (small ? 18 : 50)),
  Math.max(40, h / 2 - R - 34),
];

/** 測った明るさと音の数から、案を置きたい向き。測れないか、いまの音とほぼ同じなら、順に散らす */
export function wanted(own: Heard | null | undefined, heard: Heard | null | undefined, index: number): number {
  const x = own?.bright && heard?.bright ? Math.log2(heard.bright / own.bright) / 1.1 : 0;
  const y = own?.count && heard?.count ? -Math.log2(heard.count / own.count) : 0;
  return Math.hypot(x, y) > 0.08 ? Math.atan2(y, x) : -0.6 + (index * Math.PI) / 2;
}

/** 中心から angle の向きへ、枠に届くまでの距離 */
function room({ w, h, small, r }: Frame, angle: number): number {
  const mx = w / 2 - (small ? 62 : w < 1100 ? 250 : 310);
  const my = h / 2 - r - (small ? 94 : 52);
  const c = Math.abs(Math.cos(angle));
  const s = Math.abs(Math.sin(angle));
  return Math.min(c > 1e-3 ? mx / c : Infinity, s > 1e-3 ? my / s : Infinity);
}

/** (x, y) に置いた案が、説明も含めて占める範囲 [左, 上, 右, 下] */
function area(frame: Frame, x: number, y: number, note: string): Box {
  const r = frame.r + 8;
  const long = [...note].reduce((n, c) => n + (c > '\u2fff' ? 15.5 : 8), 8);
  if (frame.small) {
    const t = 14 + Math.ceil(long / 124) * 17;
    return [x - 66, y - (y < 0 ? r + t : r), x + 66, y + (y < 0 ? r : r + t)];
  }
  const t = r + Math.min(194, long);
  return [x - (x < 0 ? t : r), y - r, x + (x < 0 ? r : t), y + r];
}

/** 四辺の言葉(Darker など)がある範囲 */
function edges({ w, h, small }: Frame): Box[] {
  const x = w / 2;
  const y = h / 2;
  const half = small ? 48 : 70;
  return [
    [-half, -y, half, -y + 46],
    [-half, y - 46, half, y],
    [-x, -60, -x + 46, 60],
    [x - 46, -60, x, 60],
  ];
}

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/**
 * want の向きを中心に、四辺の言葉や先に置いた案(taken)と重ならない所を探す。
 * reach は 0 で円のすぐ外、1 で枠いっぱい
 */
export function settleAt(
  frame: Frame,
  { want, reach, note }: { want: number; reach: number; note: string },
  taken: Box[],
): { x: number; y: number; box: Box } {
  const filled = [...edges(frame), ...taken];
  const lo = frame.R + frame.r + 26;
  let least = Infinity;
  let best = { x: 0, y: 0, box: [0, 0, 0, 0] as Box };
  for (let i = 0; i < 64; i++) {
    const turn = Math.ceil(i / 2) * 0.1; // 0, +0.1, -0.1, +0.2 … と、望みの向きから少しずつ離れる
    const angle = want + (i % 2 ? 1 : -1) * turn;
    const hi = Math.max(lo, room(frame, angle));
    for (const k of [reach, 0.6, 1]) {
      const d = lo + (hi - lo) * k;
      const x = Math.cos(angle) * d;
      const y = Math.sin(angle) * d;
      const box = area(frame, x, y, note);
      const hit = filled.reduce((n, b) => n + overlap(box, b), 0);
      const cost = (hit > 0 ? 10 : 0) + hit / 500 + turn + (k === 1 || k === 0.6 ? 0.3 : 0);
      if (cost < least) {
        least = cost;
        best = { x, y, box };
      }
    }
  }
  return best;
}
