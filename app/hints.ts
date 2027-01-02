// 入力欄に重ねる手助け: 言葉の説明の札と、Suggestions。中身は src/lang/assist.ts が決める。

import { type Analysis, describe, complete } from '../src/lang/assist.ts';
import type { Choice, Choices } from '../src/lang/complete.ts';
import type { Card } from '../src/lang/describe.ts';
import { findClosest, el } from './dom.ts';
import type { Span } from './editor.ts';
import { measureCeiling } from './head.ts';
import type { Issue } from './message.ts';
import { tr, toJa } from './say.ts';

const REST = 220; // 説明を出すまで、ポインタを止めておく時間(ミリ秒)
const TAP = 350; // 指で触れてから説明を出すまで。文字盤が出て、画面が動き終わるのを待つ(ミリ秒)

/** 手助けを出す欄。コードの欄と、下書き */
export interface Field {
  readonly area: HTMLElement;
  /** 調べた文字(getAnalysis の src)と同じ数え方の、文字・選んでいる範囲・場所 */
  readonly text: string;
  readonly sel: Span;
  getOffsetAt: (x: number, y: number) => number | null;
  getRect: (from: number, to: number, pos?: number) => DOMRect | null;
  replace: (from: number, to: number, s: string, sel: Span) => void;
}
interface Hooks {
  /** いまの文字を調べた結果 */
  getAnalysis: () => Analysis;
  /** その位置の誤り(bad)と注意 */
  findIssuesAt: (pos: number) => (Issue & { bad?: boolean })[];
  /** import の行を足す。なければ、まだ取り込んでいない言葉は候補に出さない */
  bring?: (path: string) => void;
}

export class Hints {
  /** いま手助けしている欄 */
  private field: Field;
  private hooks: Hooks;
  private readonly card = document.body.appendChild(el('div', 'card'));
  private readonly list = document.body.appendChild(el('ul', 'offers'));
  private timer = 0;
  /** 指で触れた文字の位置。説明を出すのを待つ間だけ持つ */
  private tapped: number | null = null;
  /** 最後に触れたのは指か。古いブラウザの click は、指かどうかを教えない */
  private touched = false;
  /** Ctrl+K を押して、続きのキーを待っている */
  private chord = false;
  /** 説明を出している言葉の場所 */
  private under: DOMRect | null = null;
  /** 候補を出しているか */
  open = false;
  private found: Choices | null = null;
  private items: Choice[] = [];
  private pick = -1;
  /** 矢印で選び始めたか */
  private moved = false;
  /** 言葉を打ちかけているか */
  private typed = false;
  /** 候補を書き込んでいる途中 */
  private putting = false;
  constructor(field: Field, hooks: Hooks) {
    this.field = field;
    this.hooks = hooks;
    this.card.hidden = true;
    this.card.setAttribute('role', 'tooltip');
    this.card.setAttribute('aria-live', 'polite'); // キーで出した説明も読み上げる
    this.list.hidden = true;
    this.list.id = 'offers';
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', 'Suggestions');
    this.attach(field, hooks);
    addEventListener('resize', () => this.dismiss());
    // mousedown で入力欄のフォーカスを奪わない
    this.list.addEventListener('mousedown', e => e.preventDefault());
    this.list.addEventListener('click', e => {
      const li = findClosest(e, 'li');
      if (li) this.accept([...this.list.children].indexOf(li));
    });
  }

  /** この欄も手助けする */
  attach(field: Field, hooks: Hooks): void {
    const { area } = field;
    // 触れた欄に移ってから受け取る
    for (const k of ['pointermove', 'pointerdown', 'focus', 'keydown', 'input'] as const)
      area.addEventListener(k, () => this.turn(field, hooks), { capture: true });
    area.setAttribute('aria-autocomplete', 'list');
    area.setAttribute('aria-controls', 'offers');
    area.addEventListener('pointermove', e => this.hover(e));
    area.addEventListener('pointerleave', () => this.unhover());
    area.addEventListener('pointerdown', e => {
      this.touched = e.pointerType === 'touch';
      this.chord = false;
      this.unhover();
      this.close();
    });
    area.addEventListener('click', e => {
      if (this.touched) this.tap(this.field.getOffsetAt(e.clientX, e.clientY));
    });
    area.addEventListener('blur', () => {
      this.chord = false;
      this.unhover();
      this.close();
    });
    area.addEventListener('input', e => this.handleInput(e as InputEvent));
    area.addEventListener('compositionend', () => this.offer());
    area.addEventListener('keyup', e => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) this.close();
    });
    area.closest('#editor, #pull')?.addEventListener('scroll', () => this.dismiss());
  }
  private turn(field: Field, hooks: Hooks): void {
    if (field === this.field) return;
    this.chord = false;
    this.unhover();
    this.close();
    this.field = field;
    this.hooks = hooks;
  }

  /** 説明も候補も片付ける。コードの欄が動くと、出した場所が合わなくなる */
  dismiss(): void {
    const { tapped } = this;
    this.unhover();
    this.close();
    this.tap(tapped); // 文字盤が出て動いただけなら、動き終わってから出す
  }

  /* ---------- 説明 ---------- */

  private hover(e: PointerEvent): void {
    if (e.pointerType === 'touch' || e.buttons || e.altKey || this.open) return this.unhover();
    const { clientX: x, clientY: y } = e;
    if (this.under && x >= this.under.left && x <= this.under.right && y >= this.under.top && y <= this.under.bottom)
      return;
    this.unhover();
    this.timer = window.setTimeout(() => {
      const pos = this.field.getOffsetAt(x, y);
      if (pos !== null) this.explain(pos);
    }, REST);
  }
  private unhover(): void {
    clearTimeout(this.timer);
    this.tapped = null;
    this.under = null;
    this.card.hidden = true;
  }
  private tap(pos: number | null): void {
    if (pos === null) return;
    this.unhover();
    this.tapped = pos;
    this.timer = window.setTimeout(() => {
      this.tapped = null;
      const [from, to] = this.field.sel;
      if (!this.open && from === to) this.explain(pos);
    }, TAP);
  }
  /** カーソルのある言葉を説明する。言葉のすぐ後ろにいるときも含む */
  private explainHere(): void {
    const [at] = this.field.sel;
    this.close();
    this.unhover();
    if (!this.explain(at) && at) this.explain(at - 1);
  }

  /** 説明することがあれば出して true */
  private explain(pos: number): boolean {
    const issues = this.hooks.findIssuesAt(pos);
    const c = describe(this.hooks.getAnalysis(), pos);
    if (!c && !issues.length) return false;
    const { from, to } = c ?? issues[0];
    const rect = this.field.getRect(from, to, pos);
    if (!rect) return false;
    this.card.hidden = false;
    this.card.replaceChildren(
      ...issues.map(i => el('p', i.bad ? 'bad' : 'warn', tr(i.message))),
      ...(c ? buildBody(c) : []),
    );
    this.under = rect;
    place(this.card, rect);
    return true;
  }

  /* ---------- 候補 ---------- */

  private handleInput(e: InputEvent): void {
    if (this.putting) return;
    this.unhover();
    if (e.isComposing) return this.close();
    // 手で打っていない変更では出さない
    if (!['insertText', 'deleteContentBackward', 'insertFromComposition'].includes(e.inputType)) return this.close();
    this.offer();
  }

  private offer(asked = false): void {
    const { text, sel } = this.field;
    const [pos, end] = sel;
    if (pos !== end) return this.close();
    const found = complete(this.hooks.getAnalysis(), pos, toJa);
    const items = found?.items.filter(it => !it.bring || this.hooks.bring);
    const c = found && items?.length ? { ...found, items } : null;
    const typed = !!c && pos > c.from;
    if (!c || (!typed && !asked && !c.eager)) return this.close();
    // 打ち終わった言葉ひとつだけなら、もう手助けは要らない
    if (!asked && c.items.length === 1 && c.items[0].label === text.slice(c.from, c.to)) return this.close();
    this.found = c;
    this.items = c.items.slice(0, 60);
    this.moved = asked;
    this.typed = typed;
    this.open = true;
    this.list.replaceChildren(
      ...this.items.map((it, i) => {
        const li = el('li');
        const b = el('b', '', it.label);
        const k = el('i', '', tr(it.kind));
        li.id = `offer-${i}`;
        li.setAttribute('role', 'option');
        li.append(b, k, el('span', '', tr(it.text ?? '')));
        return li;
      }),
    );
    this.list.hidden = false;
    this.list.scrollTop = 0;
    this.select(0);
    place(this.list, this.field.getRect(c.from, Math.max(c.from + 1, pos), c.from));
  }

  private select(i: number): void {
    const n = this.items.length;
    this.pick = (i + n) % n;
    [...this.list.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === this.pick)));
    this.list.children[this.pick].scrollIntoView({ block: 'nearest' });
    this.field.area.setAttribute('aria-activedescendant', `offer-${this.pick}`);
  }

  private close(): void {
    if (!this.open) return;
    this.open = false;
    this.list.hidden = true;
    this.field.area.removeAttribute('aria-activedescendant');
  }

  private accept(i = this.pick): void {
    const it = this.items[i];
    if (!it || !this.found) return;
    const { from, to } = this.found;
    const at = from + it.caret;
    this.close();
    this.putting = true;
    this.field.replace(from, to, it.insert, [at, at]);
    this.putting = false;
    if (it.bring) this.hooks.bring?.(it.bring);
    if (/[ (]$/.test(it.insert.slice(0, it.caret))) this.offer(); // duck のように、続けて選べるものがある
  }

  /** 入力欄より先にキーを受け取る。使ったら true */
  handleKey(e: KeyboardEvent): boolean {
    if (e.isComposing || ['Control', 'Meta', 'Shift', 'Alt'].includes(e.key)) return false;
    const { chord } = this;
    const letter = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey ? e.key.toLowerCase() : '';
    this.chord = letter === 'k';
    if (this.chord) return true;
    if (chord && letter === 'i') {
      this.explainHere();
      return true;
    }
    if (e.ctrlKey && e.key === ' ') {
      this.offer(true);
      return true;
    }
    if (e.key === 'Escape' && (this.open || !this.card.hidden)) {
      this.close();
      this.unhover();
      return true;
    }
    this.unhover();
    if (!this.open || e.ctrlKey || e.metaKey || e.altKey) {
      if (e.ctrlKey || e.metaKey) this.close();
      return false;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      this.moved = true;
      this.select(this.pick + (e.key === 'ArrowDown' ? 1 : -1));
      return true;
    }
    if (e.key === 'Tab' && !e.shiftKey) {
      this.accept();
      return true;
    }
    if (e.key === 'Enter') {
      // 打ち終えた言葉の後の Enter は、ふつうの改行として扱う
      const now = this.found && this.field.text.slice(this.found.from, this.found.to);
      const done = this.items.some(it => it.label === now);
      if (this.moved || (this.typed && !done)) {
        this.accept();
        return true;
      }
      this.close();
    }
    return false;
  }
}

function buildBody(c: Card): HTMLElement[] {
  const head = el('div', 'what');
  const title = el('b');
  const at = c.at ?? '';
  const cut = at ? new RegExp(`(?<=[(, ])${at}(?=[=,)])`).exec(c.title) : null;
  if (cut) title.append(c.title.slice(0, cut.index), el('mark', '', at), c.title.slice(cut.index + at.length));
  else title.textContent = c.title;
  head.append(title, el('i', '', tr(c.kind)));
  const out: HTMLElement[] = [head];
  if (c.text) out.push(el('p', '', tr(c.text)));
  if (c.args?.length) {
    const dl = el('dl');
    for (const a of c.args) dl.append(el('dt', '', a.name), el('dd', '', tr(a.text) || '—'));
    out.push(dl);
  }
  if (c.example) out.push(el('code', '', c.example));
  if (c.note) out.push(el('small', '', tr(c.note)));
  return out;
}

/** 文字のすぐ下に置く。下に入らなければ上 */
function place(box: HTMLElement, r: DOMRect | null): void {
  if (!r) return;
  box.style.left = '0';
  box.style.top = '0';
  box.style.maxHeight = '';
  const w = box.offsetWidth;
  const h = box.offsetHeight;
  // 指で触る画面では、文字盤にも上の段にも隠れていない所
  const view = visualViewport;
  const top = Math.max(view?.offsetTop ?? 0, measureCeiling());
  const below = (view?.offsetTop ?? 0) + (view?.height ?? innerHeight) - r.bottom - 12;
  const above = r.top - top - 12;
  const down = h <= below || below >= above;
  box.style.maxHeight = `${Math.max(120, Math.min(parseFloat(getComputedStyle(box).maxHeight) || Infinity, down ? below : above))}px`;
  box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  box.style.top = `${down ? r.bottom + 4 : Math.max(top + 8, r.top - Math.min(h, above) - 4)}px`;
}
