// 画面の上下の境。上は譜面か磁石、下はコード。線を引いて高さを分け直し、ダブルクリックで半分に戻す。
// 高さは割合で持つので、窓の大きさが変わっても分け方は変わらない。狭すぎるときは CSS の min-height が止める。

import { recall, remember } from './storage.ts';

const KEY = 'ferrode.split';
const HALF = 0.5;
const STEP = 0.05; // 矢印キー 1 回で動かす割合

/** キーで動かした先の割合。0 と 1 は、止まる所まで */
const KEYS: Record<string, ((now: number) => number) | undefined> = {
  ArrowUp: now => now - STEP,
  ArrowDown: now => now + STEP,
  Home: () => 0,
  End: () => 1,
  Enter: () => HALF,
};

export class Split {
  private readonly bar: HTMLElement;
  private readonly above: HTMLElement;
  private readonly below: HTMLElement;
  private readonly onChange: () => void;
  /** つまんだ所の、線の上端からのずれ。つまんでいなければ null */
  private hold: number | null = null;
  private moved = false;

  /** above は上半分のすぐ上、below は下半分。onChange は、高さを変えたすぐ後に呼ぶ */
  constructor(bar: HTMLElement, above: HTMLElement, below: HTMLElement, onChange: () => void) {
    this.bar = bar;
    this.above = above;
    this.below = below;
    this.onChange = onChange;
    bar.addEventListener('mousedown', e => e.preventDefault()); // 引いても、コードの欄から焦点を奪わない
    bar.addEventListener('pointerdown', e => {
      if (e.button) return;
      bar.setPointerCapture(e.pointerId);
      this.hold = e.clientY - bar.getBoundingClientRect().top;
      this.moved = false;
    });
    bar.addEventListener('pointermove', e => {
      if (this.hold === null) return;
      const { top, room } = this.span;
      this.moved = true;
      this.put((e.clientY - this.hold - top) / room);
    });
    for (const end of ['pointerup', 'pointercancel'] as const)
      bar.addEventListener(end, () => {
        if (this.hold !== null && this.moved) this.settle();
        this.hold = null;
      });
    bar.addEventListener('dblclick', () => this.resetToHalf());
    bar.addEventListener('keydown', e => {
      const to = KEYS[e.key];
      if (!to || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (e.key === 'Enter') {
        this.resetToHalf();
        return;
      }
      this.put(to(this.share));
      this.settle();
    });
    const kept = Number(recall(KEY) ?? HALF);
    this.put(kept > 0 && kept < 1 ? kept : HALF);
  }

  /** 上半分の上端と、上下で分け合う高さ */
  private get span(): { top: number; room: number } {
    const top = this.above.getBoundingClientRect().bottom;
    return { top, room: Math.max(1, this.below.getBoundingClientRect().bottom - top - this.bar.offsetHeight) };
  }
  /** いま見えている、上半分の割合 */
  private get share(): number {
    const { top, room } = this.span;
    return (this.bar.getBoundingClientRect().top - top) / room;
  }
  private put(share: number): void {
    document.body.style.setProperty('--upper', String(Math.max(0, Math.min(1, share))));
    this.bar.setAttribute('aria-valuenow', String(Math.round(this.share * 100)));
    this.onChange();
  }
  /** 止まった所の割合に合わせて、覚えておく */
  private settle(): void {
    const { share } = this;
    this.put(share);
    remember(KEY, share.toFixed(4));
  }
  private resetToHalf(): void {
    this.put(HALF);
    remember(KEY, String(HALF));
  }
}
