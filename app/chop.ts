// 譜面の上で小節を切り分ける。結果はトラックの行の末尾に「| chop 8 0 1 2*3 …」と書くだけで、
// 演奏の状態は常に文字の側にある。上半分は文字との行き来、下半分は帯の操作。

import type { Arg, Stage, TrackSt } from '../src/lang/syntax.ts';
import { findClosest, el } from './dom.ts';
import type { Change } from './files.ts';

/** 断片 1 つ。k は元の番号、roll は連打の回数 */
export interface Slice {
  k: number;
  roll: number;
}
/** 断片の並び。null は無音 */
export type Slices = (Slice | null)[];
/** 文の中の chop。slices は、帯で表せない書き方なら null */
export interface Chopped {
  stage: Stage;
  n: number;
  slices: Slices | null;
}

const makeNatural = (n: number): Slices => Array.from({ length: n }, (_, k) => ({ k, roll: 1 }));
const isNatural = (s: Slices) => s.every((x, i) => x?.k === i && x.roll === 1);

/** 選べる切り方。4 拍子なら 4・8・16、7/8 拍子なら 7・14・28 */
export const listGrids = (beats: number): number[] => {
  const b = Number.isInteger(beats) ? beats : Math.max(1, Math.round(beats * 2));
  return [b, b * 2, b * 4].filter(n => n <= 64);
};

/**
 * 文の中の chop を読む。
 * < > などを使って手で書いたものは、帯では表せないので slices が null になる
 */
export function readChop(st: TrackSt): Chopped | null {
  const stage = st.stages.findLast(s => s.name === 'chop');
  if (!stage) return null;
  const [count, order] = stage.args;
  const n = count.k === 'num' ? count.v : 0;
  const items = order.k === 'seq' ? order.items : [];
  const isNum = (x: Arg): x is Arg & { k: 'num'; v: number } => x.k === 'num' && Number.isInteger(x.v);
  const slices = items.map(({ node, w }): Slice | null | undefined => {
    if (w !== 1) return undefined;
    if (node.k === 'rest') return null;
    const at = node.k === 'fast' ? node.node : node;
    const roll = node.k !== 'fast' ? 1 : isNum(node.arg) ? node.arg.v : 0;
    return isNum(at) && at.v >= 0 && at.v < n && roll >= 1 ? { k: at.v, roll } : undefined;
  });
  const whole = slices.every(s => s !== undefined) ? slices : [];
  return { stage, n, slices: whole.length === n && n > 0 ? whole : null };
}

export const formatChop = (s: Slices): string =>
  `chop ${s.length} ${s.map(x => (x ? `${x.k}${x.roll > 1 ? `*${x.roll}` : ''}` : '.')).join(' ')}`;

/** 刻みを変える。細かくするときは断片を割り、粗くするときは頭の断片を残す */
export function regrid(s: Slices, n: number): Slices {
  const m = s.length;
  if (n % m === 0) {
    const f = n / m;
    return s.flatMap(x => Array.from({ length: f }, (_, i) => x && { k: x.k * f + i, roll: x.roll }));
  }
  if (m % n === 0) {
    const f = m / n;
    return Array.from({ length: n }, (_, i) => {
      const x = s[i * f];
      return x && { k: Math.floor(x.k / f), roll: x.roll };
    });
  }
  return makeNatural(n);
}

/** トラックの文を slices に合わせる書き換え [from, to, 文字]。元の順のままなら chop を外す */
export function editChop(src: string, st: TrackSt, slices: Slices): Change | null {
  const old = readChop(st)?.stage;
  if (isNatural(slices)) {
    if (!old) return null;
    return [st.from + src.slice(st.from, old.from).replace(/\s*\|\s*$/, '').length, old.to, ''];
  }
  if (old) return [old.from, old.to, formatChop(slices)];
  const last = st.stages.at(-1)?.to ?? st.headTo;
  return [last, last, `${src.slice(st.from, last).includes('\n') ? '\n  ' : ' '}| ${formatChop(slices)}`];
}

const STEP = 16; // 連打を一つ増やすのに、縦へ動かす長さ(px)
const ROLLS = 8;
const SIDE: Record<string, number | undefined> = { ArrowLeft: -1, ArrowRight: 1 };
const UP: Record<string, number | undefined> = { ArrowUp: 1, ArrowDown: -1 };

interface Hooks {
  /** トラックのいまの様子。切り分けられなければ null */
  read: (name: string) => { beats: number; chop: Chopped | null } | null;
  /** 文字へ書き戻す */
  write: (name: string, slices: Slices) => void;
  say: (text: string) => void;
  /** 帯を開いた・閉じた */
  onOpen: () => void;
}
/** つまんでいる断片。way は、動き出した向きで決まる手 */
interface Drag {
  i: number;
  x: number;
  y: number;
  way: 'swap' | 'roll' | null;
  over?: number;
}

/** 開いているトラックの下に出る帯。断片一つが、一つのボタンになる */
export class Chop {
  readonly box: HTMLElement;
  private readonly hooks: Hooks;
  /** 開いているトラック */
  name: string | null = null;
  /** 選べる刻みと、いまの刻み */
  grids: number[] = [];
  grid = 0;
  private slices: Slices | null = null;
  private drag: Drag | null = null;
  /** Esc で閉じた後に呼ぶ */
  onClose: ((name: string) => void) | null = null;
  constructor(box: HTMLElement, hooks: Hooks) {
    this.box = box;
    this.hooks = hooks;
    box.setAttribute('role', 'group');
    box.addEventListener('pointerdown', e => this.handleDown(e));
    box.addEventListener('pointermove', e => this.handleMove(e));
    box.addEventListener('pointerup', e => this.handleUp(e));
    box.addEventListener('pointercancel', () => {
      this.drag = null;
      this.show();
    });
    box.addEventListener('keydown', e => this.handleKey(e));
    box.addEventListener('contextmenu', e => {
      if (this.drag) e.preventDefault();
    });
  }

  toggle(name: string | null): void {
    this.name = this.name === name ? null : name;
    this.grid = 0;
    this.hooks.onOpen();
    if (this.name && this.slices)
      this.hooks.say('Click a slice to cut it  /  Drag sideways to swap, with Shift to copy  /  Drag up to roll');
    if (this.name && !this.slices) this.hooks.say('This chop is written by hand, so edit it in the code');
  }

  /** 文字が変わるたびに、読み直して描き直す */
  sync(): void {
    const at = this.name === null ? null : this.hooks.read(this.name);
    if (!at) {
      this.name = null;
      this.slices = null;
      this.box.hidden = true;
      return;
    }
    this.grids = listGrids(at.beats);
    if (at.chop) {
      this.slices = at.chop.slices;
      this.grid = at.chop.n;
      if (!this.grids.includes(this.grid)) this.grids = [...this.grids, this.grid].sort((a, b) => a - b);
    } else this.slices = makeNatural((this.grid = this.grids.includes(this.grid) ? this.grid : this.grids[1]));
    this.box.hidden = false;
    this.box.setAttribute('aria-label', `Slices of ${this.name}`);
    this.show();
  }

  get edited(): boolean {
    return !this.slices || !isNatural(this.slices);
  }

  private show(slices = this.slices): void {
    const n = slices?.length ?? 0;
    if (this.box.childElementCount !== n)
      this.box.replaceChildren(
        ...Array.from({ length: n }, (_, i) => {
          const b = el('button', '', el('b'), el('i'));
          b.type = 'button';
          b.dataset.i = String(i);
          return b;
        }),
      );
    this.box.classList.toggle('tight', n > 0 && this.box.clientWidth / n < 56);
    [...this.box.children].forEach((b, i) => {
      const x = slices?.[i];
      const [number, times] = b.children;
      b.className = [
        x ? '' : 'cut',
        x && x.k !== i ? 'moved' : '',
        this.drag?.over === i && this.drag.i !== i ? 'over' : '',
        this.drag?.i === i ? 'held' : '',
      ]
        .filter(Boolean)
        .join(' ');
      number.textContent = x ? String(x.k) : '';
      times.textContent = x && x.roll > 1 ? `×${x.roll}` : '';
      b.setAttribute(
        'aria-label',
        `Place ${i}: ${x ? `slice ${x.k}${x.roll > 1 ? `, rolled ${x.roll} times` : ''}` : 'cut'}`,
      );
    });
  }

  /* 書き換えの三つの手。どれも新しい列を返す */
  private cut(s: Slices, i: number): Slices {
    return s.with(i, s[i] ? null : { k: i, roll: 1 });
  }
  private swap(s: Slices, i: number, j: number, copy: boolean): Slices {
    return copy ? s.with(j, s[i]) : s.with(i, s[j]).with(j, s[i]);
  }
  private roll(s: Slices, i: number, by: number): Slices {
    const x = s[i] ?? { k: i, roll: 1 };
    return s.with(i, { ...x, roll: Math.max(1, Math.min(ROLLS, x.roll + by)) });
  }

  private commit(slices: Slices): void {
    if (this.name !== null && JSON.stringify(slices) !== JSON.stringify(this.slices))
      this.hooks.write(this.name, slices);
    this.show();
  }
  setGrid(n: number): void {
    this.grid = n;
    if (this.slices && this.edited) this.commit(regrid(this.slices, n));
    else this.hooks.onOpen();
  }
  clear(): void {
    if (this.name !== null) this.hooks.write(this.name, makeNatural(this.slices?.length ?? this.grids[1]));
  }

  private findSlot(e: PointerEvent, n: number): number {
    const r = this.box.getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n)));
  }
  private handleDown(e: PointerEvent): void {
    const b = findClosest(e, 'button');
    if (!b || e.button) return;
    this.box.setPointerCapture(e.pointerId);
    this.drag = { i: Number(b.dataset.i), x: e.clientX, y: e.clientY, way: null };
    b.focus({ preventScroll: true });
  }
  private handleMove(e: PointerEvent): void {
    const d = this.drag;
    const s = this.slices;
    if (!d || !s) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.way && Math.hypot(dx, dy) > 7) d.way = Math.abs(dx) > Math.abs(dy) ? 'swap' : 'roll'; // 先に動いた向きで、手を決める
    if (d.way === 'swap') {
      d.over = this.findSlot(e, s.length);
      this.show();
    }
    if (d.way === 'roll') this.show(this.roll(s, d.i, Math.round(-dy / STEP)));
  }
  private handleUp(e: PointerEvent): void {
    const d = this.drag;
    const s = this.slices;
    this.drag = null;
    if (!d || !s) return;
    if (!d.way) this.commit(this.cut(s, d.i));
    else if (d.way === 'swap') this.commit(this.swap(s, d.i, this.findSlot(e, s.length), e.shiftKey));
    else this.commit(this.roll(s, d.i, Math.round((d.y - e.clientY) / STEP)));
  }
  private handleKey(e: KeyboardEvent): void {
    const i = Number(findClosest(e, 'button')?.dataset.i);
    const s = this.slices;
    const n = s?.length;
    if (!s || !n || Number.isNaN(i) || e.ctrlKey || e.metaKey) return;
    const side = SIDE[e.key];
    const up = UP[e.key];
    if (e.key === 'Escape') {
      const name = this.name;
      this.toggle(name);
      if (name !== null) this.onClose?.(name);
    } else if (e.key === 'Enter' || e.key === ' ') this.commit(this.cut(s, i));
    else if (up) this.commit(this.roll(s, i, up));
    else if (side) {
      const j = (i + side + n) % n;
      if (e.altKey) this.commit(this.swap(s, i, j, e.shiftKey));
      this.box.querySelectorAll('button')[j]?.focus();
    } else return;
    e.preventDefault();
  }
}
