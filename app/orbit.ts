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
export function makeFrame(w: number, h: number): Frame {
  const small = w < 700;
  return {
    w,
    h,
    small,
    R: clamp(h * 0.2, 44, small ? 58 : 104),
    r: clamp(h * 0.105, 24, small ? 29 : 58),
  };
}

/** 円を動かせる幅と高さの半分。ここまで引くと、明るさや音の数が最大になる */
export const measureSpan = ({ w, h, R, small }: Frame): Point => [
  Math.max(40, w / 2 - R - (small ? 18 : 50)),
  Math.max(40, h / 2 - R - 34),
];

/** 測った明るさと音の数から、案を置きたい向き。測れないか、いまの音とほぼ同じなら、順に散らす */
export function computeWanted(own: Heard | null | undefined, heard: Heard | null | undefined, index: number): number {
  const x = own?.bright && heard?.bright ? Math.log2(heard.bright / own.bright) / 1.1 : 0;
  const y = own?.count && heard?.count ? -Math.log2(heard.count / own.count) : 0;
  return Math.hypot(x, y) > 0.08 ? Math.atan2(y, x) : -0.6 + (index * Math.PI) / 2;
}

/** 案の中心を置ける、幅と高さの半分。説明の分を空けておく */
const getReach = ({ w, h, small, r }: Frame): Point => [
  w / 2 - (small ? 70 : w < 1100 ? 250 : 310),
  h / 2 - r - (small ? 94 : 52),
];

/** (x, y) に置いた案の、円と説明が占める範囲。狭い画面では説明を外側の上か下に、ほかでは外側の横に付ける */
function measureArea({ w, small, r: radius }: Frame, x: number, y: number, note: string): Box[] {
  const r = radius + 6;
  const long = [...note].reduce((n, c) => n + (c > '\u2fff' ? 15.5 : 8), 8);
  if (small) {
    const tall = 8 + Math.ceil(long / 124) * 17;
    const disc: Box = [x - r, y - r, x + r, y + r];
    const side = w / 2 - 70;
    const mid = clamp(x, -side, side); // 説明は、左右の端で止まる
    return [disc, y < 0 ? [mid - 66, y - r - tall, mid + 66, y - r] : [mid - 66, y + r, mid + 66, y + r + tall]];
  }
  const t = r + Math.min(194, long);
  return [[x - (x < 0 ? t : r), y - r, x + (x < 0 ? r : t), y + r]];
}
/** 舞台の上下からはみ出す分だけ、内へずらす長さ */
function measureInset({ h }: Frame, boxes: Box[]): number {
  const over = -h / 2 - Math.min(...boxes.map(b => b[1]));
  const under = Math.max(...boxes.map(b => b[3])) - h / 2;
  return Math.max(0, over) - Math.max(0, under);
}

/** 四辺の言葉(Darker など)がある範囲 */
function listEdges({ w, h, small }: Frame): Box[] {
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

const measureOverlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/**
 * want の向きを中心に、四辺の言葉や先に置いた案(taken)と重ならない所を探す。
 * reach は 0 で円のすぐ外、1 で枠いっぱい。舞台は横に長いことが多いので、円ではなく、横に広い楕円の上に並べる
 */
export function settleAt(
  frame: Frame,
  { want, reach, note }: { want: number; reach: number; note: string },
  taken: Box[],
): { x: number; y: number; boxes: Box[] } {
  const filled = [...listEdges(frame), ...taken];
  const lo = frame.R + frame.r + 26;
  const [mx, my] = getReach(frame);
  const places = Array.from({ length: 64 }, (_, i) => {
    const turn = Math.ceil(i / 2) * 0.1; // 0, +0.1, -0.1, +0.2 … と、望みの向きから少しずつ離れる
    const angle = want + (i % 2 ? 1 : -1) * turn;
    return [reach, 0.6, 1].map(k => {
      const wide = Math.cos(angle) * (lo + (Math.max(lo, mx) - lo) * k);
      const tall = Math.sin(angle) * (lo + (Math.max(lo, my) - lo) * k);
      const y = tall + measureInset(frame, measureArea(frame, wide, tall, note));
      const x = (wide < 0 ? -1 : 1) * Math.max(Math.abs(wide), Math.sqrt(Math.max(0, lo * lo - y * y))); // 内へずらした分は、横へ逃がす
      const boxes = measureArea(frame, x, y, note);
      const hit = boxes.flatMap(a => filled.map(b => measureOverlap(a, b))).reduce((n, v) => n + v, 0);
      return { x, y, boxes, cost: (hit > 0 ? 10 : 0) + hit / 500 + turn + (k === 1 || k === 0.6 ? 0.3 : 0) };
    });
  }).flat();
  const { x, y, boxes } = places.reduce((best, p) => (p.cost < best.cost ? p : best));
  return { x, y, boxes };
}
