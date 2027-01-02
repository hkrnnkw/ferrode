// 繰り返す小節を選ぶ所。小節番号の左のボタンと、番号の上のドラッグの両方から選べる。
// 練習や手直しのための道具なので、曲の文字には書かない。

import type { Loop as Range } from '../src/runtime/transport.ts';
import { ICONS } from './icons.ts';

export const LENGTHS = [1, 2, 4, 8];

/** 小節 bar を含む n 小節のまとまり。4 なら 1-4、5-8 のように、曲の区切りにそろえる */
export const makeBlock = (bar: number, n: number): Range => {
  const a = Math.floor(bar / n) * n;
  return [a, a + n];
};

interface Hooks {
  /** いまの小節 */
  getHere: () => number;
  /** 画面の横位置にある小節 */
  getBarAt: (x: number) => number;
  /** 選び直したとき。外したら null */
  onChange: (range: Range | null) => void;
}

export class Loop {
  private readonly box: HTMLElement;
  private readonly hooks: Hooks;
  range: Range | null = null;
  /** 最後に選んだ長さ */
  private size = 4;
  /** 引いている途中の、始めの小節と、いまの範囲と、引く前の範囲 */
  private from: number | undefined;
  private draft: Range | undefined;
  private was: Range | null = null;
  /** ruler は小節番号に重ねた帯 */
  constructor(box: HTMLElement, ruler: HTMLElement, hooks: Hooks) {
    this.box = box;
    this.hooks = hooks;
    const { getHere, getBarAt } = hooks;
    const on = document.createElement('button');
    on.className = 'again';
    on.innerHTML = ICONS.loop;
    on.title = 'Loop these bars (Ctrl+Shift+.)';
    on.setAttribute('aria-label', 'Loop');
    on.onclick = () => this.toggle();
    box.append(
      on,
      ...LENGTHS.map(n => {
        const b = document.createElement('button');
        b.value = b.textContent = String(n);
        b.title = n === 1 ? 'Loop 1 bar' : `Loop ${n} bars`;
        b.setAttribute('aria-label', b.title);
        b.onclick = () => this.set(makeBlock(this.range?.[0] ?? getHere(), n));
        return b;
      }),
    );
    ruler.title = 'Click a bar to loop it, or drag across several';
    ruler.addEventListener('pointerdown', e => {
      if (e.button) return;
      ruler.setPointerCapture(e.pointerId);
      this.from = getBarAt(e.clientX);
      this.was = this.range;
      this.drag(e);
    });
    ruler.addEventListener('pointermove', e => {
      if (this.from !== undefined) this.drag(e);
    });
    ruler.addEventListener('pointerup', () => {
      if (this.from === undefined || !this.draft) return;
      const [a, b] = this.draft;
      const same = this.was && this.was[0] === a && this.was[1] === b;
      this.from = this.draft = undefined;
      this.set(same ? null : [a, b]); // もう一度同じ所を押すと外れる
    });
    ruler.addEventListener('pointercancel', () => {
      this.from = this.draft = undefined;
    });
    this.show();
  }

  /** 引いている途中は見た目だけ。離した所で決まる */
  private drag(e: PointerEvent): void {
    const c = this.hooks.getBarAt(e.clientX);
    const from = this.from ?? c;
    this.draft = [Math.min(from, c), Math.max(from, c) + 1];
  }
  /** 譜面に示す範囲 */
  get shown(): Range | null {
    return this.draft ?? this.range;
  }

  toggle(): void {
    this.set(this.range ? null : makeBlock(this.hooks.getHere(), this.size));
  }
  set(range: Range | null): void {
    this.range = range;
    if (range && LENGTHS.includes(range[1] - range[0])) this.size = range[1] - range[0];
    this.show();
    this.hooks.onChange(range);
  }
  private show(): void {
    const n = this.range && this.range[1] - this.range[0];
    this.box.firstElementChild?.setAttribute('aria-pressed', String(!!this.range));
    for (const b of this.box.querySelectorAll<HTMLButtonElement>('[value]'))
      b.setAttribute('aria-pressed', String(Number(b.value) === n));
  }
}
