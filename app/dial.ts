// 音の形。2 小節を一周に巻く。上が頭で、時計回りに進む。
// 高さのある音は、高いほど外側。打楽器は、強いほど幅が広い。

import { F } from '../src/core/fraction.ts';
import { usesPitch } from '../src/lang/lint.ts';
import type { Program } from '../src/lang/program.ts';

/** 円に描く音。t は頭からの小節数、d は長さ、flat は高さのない音。id は場所と高さ、full は音色や長さも含めた見分け */
export interface Dot {
  t: number;
  d: number;
  midi: number;
  vel: number;
  flat: boolean;
  id: string;
  full: string;
}

export const TURN = 2; // 一周の小節数
const cache = new WeakMap<Program, Map<string, Dot[]>>();
/** program の中の name が、bar からの一周で鳴らす音 */
export function collectDots(program: Program, name: string, bar: number): Dot[] {
  const m = cache.get(program) ?? new Map<string, Dot[]>();
  cache.set(program, m);
  const key = `${name}/${bar}`;
  const known = m.get(key);
  if (known) return known;
  if (m.size > 12) m.clear();
  const track = program.tracks.get(name); // 引いている間に何度も呼ぶので、このトラックだけを調べる
  const evs = track
    ? program.collectStarts(track, F(bar), F(bar + TURN), ev => program.finish(track, ev, true, true))
    : [];
  const dots = evs.map(e => {
    const t = e.cycle.valueOf() - bar;
    const id = `${t.toFixed(4)}/${e.midi.toFixed(2)}`;
    return {
      t,
      d: Math.min(e.dur, TURN - t),
      midi: e.midi,
      vel: e.vel,
      flat: !usesPitch(e.synth),
      id,
      full: `${id}/${e.dur.toFixed(3)}/${e.synth.id}/${e.vel}/${JSON.stringify(e.p)}`,
    };
  });
  m.set(key, dots);
  return dots;
}
export interface Difference {
  /** 新しく入ったか、鳴り方の変わった音 */
  fresh: Set<Dot>;
  gone: Dot[];
  came: number;
  left: number;
  /** 変わった音の割合 */
  ratio: number;
}
/** was から now へ、入った音・抜けた音・同じ場所のまま音色や長さの変わった音 */
export function compare(was: Dot[], now: Dot[]): Difference {
  const a = new Map(was.map(e => [e.id, e]));
  const b = new Map(now.map(e => [e.id, e]));
  const n = now.filter(e => !a.has(e.id));
  const o = was.filter(e => !b.has(e.id));
  return {
    fresh: new Set(now.filter(e => a.get(e.id)?.full !== e.full)),
    gone: o,
    came: n.length,
    left: o.length,
    ratio:
      (n.length + o.length + now.filter(e => a.has(e.id) && a.get(e.id)?.full !== e.full).length * 0.5) /
      Math.max(1, new Set([...a.keys(), ...b.keys()]).size),
  };
}

/** 高さごとの、内側(0)から外側(1)までの位置 */
export interface Heights {
  count: number;
  of: Map<number, number>;
}
/** 高さの割り振り。出てくる高さを低い順に、内側から均等に並べる。飛び抜けた音があっても、面を使い切れる */
export const measureRange = (lists: Dot[][]): Heights => {
  const all = [
    ...new Set(
      lists
        .flat()
        .filter(e => !e.flat)
        .map(e => Math.round(e.midi * 2) / 2),
    ),
  ].sort((a, b) => a - b);
  return { count: all.length, of: new Map(all.map((m, i) => [m, all.length > 1 ? i / (all.length - 1) : 0.5])) };
};

interface Look {
  ink: string;
  mark: string;
  faint: string;
  span: Heights;
  fresh?: Set<Dot> | null;
  gone?: Dot[];
  head?: number | null;
  hole?: number;
  up?: number;
}

const { cos, sin, exp, min, max, abs, floor, round, PI } = Math;
/**
 * 銅版画のように、細い輪の線で面を埋め、音の所だけ線を太らせる。
 * 音は時計回りに、打った所で急に太くなって、細りながら消える。高い音ほど外側の輪、打楽器は強いほど多くの輪にかかる。
 * r は外側の半径、hole は中央の空き。ink は変わらない音、mark は新しい音の色。抜けた音は輪郭だけを faint で残す。
 * head(いまの位置)があれば、鳴っている音がひと回り太くなる
 */
export function drawDial(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  now: Dot[],
  { ink, mark, faint, span, fresh = null, gone = [], head = null, hole = 0.14, up = 1 }: Look,
): void {
  const n = max(6, min(18, round((r * (0.94 - hole)) / 4.6)));
  const pitch = (r * (0.94 - hole)) / n;
  const size = max(144, round((r * 3.6) / 32) * 32);
  const at = head === null ? null : ((head % TURN) + TURN) % TURN;
  const getRadius = (i: number) => r * hole + (i + 0.5) * pitch;
  const full = pitch * 0.84;
  const even = span.count < 2;
  /** 音の集まりを、輪ごとの線の太さにする */
  const makeField = (list: Dot[]) => {
    const f = new Float32Array(n * size);
    for (const e of list) {
      const long = e.flat ? 0.05 : e.d;
      const tail = e.flat ? 0.1 : min(0.05, e.d * 0.6);
      const past = at === null ? 0 : (at - e.t + TURN) % TURN;
      const live = at === null || past < long ? 1 : 0.76 + 0.24 * exp(-(past - long) * 6);
      const wide = e.flat
        ? n * (0.16 + 0.34 * min(1, e.vel))
        : even
          ? n * 0.34
          : max(1.1, min(n * 0.2, (n * 0.52) / span.count));
      const mid =
        e.flat || even ? (n - 1) / 2 : wide * 0.6 + (n - 1 - wide * 1.2) * (span.of.get(round(e.midi * 2) / 2) ?? 0.5);
      const from = round((e.t / TURN) * size);
      const to = min(size, from + max(2, round(((long + tail) / TURN) * size)));
      for (let i = max(0, floor(mid - wide)); i < n && i <= mid + wide + 1; i++) {
        const k = abs(i - mid) / (wide + 0.35);
        if (k >= 1) continue;
        const thick = full * live * (0.55 + 0.45 * min(1, e.vel)) * (1 - k * k * (e.flat ? 0.75 : 0.6));
        const short = 1 - k * k * (e.flat ? 0.6 : 0);
        for (let j = from; j < to; j++) {
          const t = (((j - from) / size) * TURN) / short;
          const v = t < long ? 1 - (0.25 * t) / long : 0.75 * (1 - (t - long) / tail);
          if (v > 0) f[i * size + j] = max(f[i * size + j], v * thick);
        }
      }
    }
    return f;
  };
  const toAngle = (j: number) => -PI / 2 + (j / size) * PI * 2;
  /** 太った所だけを、閉じた形にしてたどる */
  const trace = (f: Float32Array, least: number) => {
    g.beginPath();
    for (let i = 0; i < n; i++)
      for (let j = 0; j < size; j++) {
        if (f[i * size + j] <= least) continue;
        const from = j;
        while (j < size && f[i * size + j] > least) j++;
        const q = getRadius(i);
        for (let k = from; k < j; k++) {
          const a = toAngle(k);
          const o = q + f[i * size + k] / 2;
          g[k === from ? 'moveTo' : 'lineTo'](cos(a) * o, sin(a) * o);
        }
        for (let k = j - 1; k >= from; k--) {
          const a = toAngle(k);
          const o = q - f[i * size + k] / 2;
          g.lineTo(cos(a) * o, sin(a) * o);
        }
        g.closePath();
      }
  };
  g.save();
  g.translate(x, y);
  g.lineJoin = 'round';
  g.strokeStyle = ink;
  g.lineWidth = 0.7;
  g.globalAlpha = 0.34 * up;
  g.beginPath();
  for (let i = 0; i < n; i++) {
    g.moveTo(getRadius(i), 0);
    g.arc(0, 0, getRadius(i), 0, PI * 2);
  }
  g.stroke();
  if (gone.length) {
    g.strokeStyle = faint;
    g.lineWidth = 0.6;
    g.globalAlpha = 0.55;
    trace(makeField(gone), 0.5);
    g.stroke();
  }
  g.globalAlpha = up;
  g.fillStyle = ink;
  trace(makeField(fresh ? now.filter(e => !fresh.has(e)) : now), 0.5);
  g.fill();
  if (fresh?.size) {
    g.fillStyle = mark;
    trace(makeField([...fresh]), 0.5);
    g.fill();
  }
  g.restore();
}
