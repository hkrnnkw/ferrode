// 繰り返す小節を選ぶ所。小節番号の左のボタンと、番号の上のドラッグの両方から選べる。
// 練習や手直しのための道具なので、曲の文字には書かない。

import { ICONS } from './icons.ts';

export const LENGTHS = [1, 2, 4, 8];

/** 小節 bar を含む n 小節のまとまり。4 なら 1-4、5-8 のように、曲の区切りにそろえる */
export const block = (bar, n) => {
  const a = Math.floor(bar / n) * n;
  return [a, a + n];
};

export class Loop {
  /** ruler は小節番号に重ねた帯。here() はいまの小節、barAt(x) は横位置の小節、change(範囲か null) は選び直したとき */
  constructor(box, ruler, { here, barAt, change }) {
    Object.assign(this, { box, ruler, here, barAt, change, range: null, size: 4 });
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
        b.value = n;
        b.textContent = n;
        b.title = n === 1 ? 'Loop 1 bar' : `Loop ${n} bars`;
        b.setAttribute('aria-label', b.title);
        b.onclick = () => this.set(block(this.range?.[0] ?? here(), n));
        return b;
      }),
    );
    ruler.title = 'Click a bar to loop it, or drag across several';
    ruler.addEventListener('pointerdown', e => {
      if (e.button) return;
      ruler.setPointerCapture(e.pointerId);
      this.from = barAt(e.clientX);
      this.was = this.range;
      this.drag(e);
    });
    ruler.addEventListener('pointermove', e => {
      if (this.from !== undefined) this.drag(e);
    });
    ruler.addEventListener('pointerup', () => {
      if (this.from === undefined) return;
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
  drag(e) {
    const c = this.barAt(e.clientX);
    this.draft = [Math.min(this.from, c), Math.max(this.from, c) + 1];
  }
  /** 譜面に示す範囲 */
  get shown() {
    return this.draft ?? this.range;
  }

  toggle() {
    this.set(this.range ? null : block(this.here(), this.size));
  }
  set(range) {
    this.range = range;
    if (range && LENGTHS.includes(range[1] - range[0])) this.size = range[1] - range[0];
    this.show();
    this.change(range);
  }
  show() {
    const n = this.range && this.range[1] - this.range[0];
    this.box.firstChild.setAttribute('aria-pressed', !!this.range);
    for (const b of this.box.querySelectorAll('[value]')) b.setAttribute('aria-pressed', Number(b.value) === n);
  }
}
