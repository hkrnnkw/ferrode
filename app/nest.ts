// 欄に添える候補の一覧。欄のすぐ下に開き、中のある項目は横へ続きを開く。
//
// 欄は二通り。文字の欄(input)には、いつでもそのまま書けて、打てば、合うものだけを入れ子にせずに並べる。
// 押す欄(button)は、候補から選ぶだけ。どちらも焦点は欄に置いたままにし、選んだものは欄の value に入れる

import { findClosest, el } from './dom.ts';
import type { Choice } from './models.ts';

const EDGE = 8; // 画面の端との間
const ROOM = 260; // 欄の下にこれだけ空いていれば、長い一覧でも下に開く
const SLOPE = 160; // 横の続きへ斜めに向かう間、途中の項目を開かずに待つ時間(ミリ秒)

const collectLeaves = (list: Choice[]): Choice[] => list.flatMap(c => (c.kids.length ? collectLeaves(c.kids) : [c]));
const holds = (c: Choice, id: string): boolean => c.id === id || c.kids.some(k => holds(k, id));
const isFinger = (e: Event) => e instanceof PointerEvent && e.pointerType === 'touch';

export class Nest {
  /** 文字の欄の右端に置く矢印。候補があるときだけ出す */
  readonly arrow = el('button', 'arrow');
  readonly root = el('ul', 'nest');
  private readonly field: HTMLInputElement | HTMLButtonElement;
  /** 候補から選んで、欄を書き換えた */
  private readonly onPick: () => void;
  private choices: Choice[] = [];
  private readonly meant = new WeakMap<Element, Choice>();
  /** いま選んでいる項目 */
  private at: HTMLElement | null = null;
  private slope = 0;

  constructor(field: HTMLInputElement | HTMLButtonElement, label: string, onPick: () => void) {
    this.field = field;
    this.onPick = onPick;
    const { root, arrow } = this;
    root.id = `${field.id}-nest`;
    root.popover = 'manual';
    const popup = this.writes ? 'tree' : 'listbox';
    root.role = popup;
    root.ariaLabel = arrow.ariaLabel = label;
    arrow.type = 'button';
    arrow.tabIndex = -1; // キーボードでは、欄の中の ↓ で開く
    field.role = 'combobox';
    field.setAttribute('aria-haspopup', popup);
    field.setAttribute('aria-controls', root.id);
    this.offer([]);

    const press = (e: Event) => {
      if (!isFinger(e)) field.focus();
      this.toggle();
    };
    if (field instanceof HTMLInputElement) {
      field.autocomplete = 'off';
      field.setAttribute('aria-autocomplete', 'list');
      field.addEventListener('click', e => !isFinger(e) && this.toggle()); // 指では、文字を打つ用意だけをする
      field.addEventListener('input', e => !(e as InputEvent).isComposing && this.match());
      field.addEventListener('compositionend', () => this.match());
      arrow.onclick = press;
    } else {
      field.addEventListener('click', press);
      // 押す欄の Space は、離したときにも押したことになる
      field.onkeyup = e => {
        if (e.key === ' ') e.preventDefault();
      };
    }
    field.onkeydown = e => this.handleKey(e);
    field.addEventListener('blur', () => this.close());
    // 欄の焦点を奪わない
    for (const x of [root, arrow]) x.addEventListener('mousedown', e => e.preventDefault());
    root.addEventListener('pointermove', e => this.hover(e));
    root.addEventListener('pointerleave', () => clearTimeout(this.slope));
    root.addEventListener('click', e => {
      const li = findClosest(e, 'li');
      if (li) this.take(li, isFinger(e) && !!li.querySelector(':scope > :popover-open'));
    });
    // 指で開いたときは欄に焦点がないので、blur では閉じられない
    addEventListener(
      'pointerdown',
      e => {
        if (e.target instanceof Node && ![field, arrow, root].some(x => x.contains(e.target as Node))) this.close();
      },
      true,
    );
    // scroll と toggle は上へ伝わらないので、降りてくるときに受ける
    addEventListener('scroll', () => this.settle(), true);
    addEventListener('resize', () => this.settle());
    addEventListener('toggle', e => e.target !== root && !field.checkVisibility() && this.close(), true);
  }

  /** 文字の欄か */
  private get writes(): boolean {
    return this.field instanceof HTMLInputElement;
  }
  get empty(): boolean {
    return !this.choices.length;
  }
  offer(choices: Choice[]): void {
    this.choices = choices;
    this.arrow.hidden = this.empty;
    this.close();
  }

  /* ---------- 開け閉め ---------- */

  private get open(): boolean {
    return this.root.matches(':popover-open');
  }
  close(): void {
    clearTimeout(this.slope);
    this.at = null;
    if (this.open) this.root.hidePopover();
    this.root.replaceChildren(); // 開いていた続きも、いっしょに片付ける
    this.field.ariaExpanded = 'false';
    this.field.removeAttribute('aria-activedescendant');
  }
  private toggle(): void {
    if (this.open) this.close();
    else this.show(this.choices);
  }
  /** 打った言葉をどれも含むものだけを、入れ子にせずに並べる */
  private match(): void {
    const typed = this.field.value.trim().toLowerCase();
    if (!typed) return this.show(this.choices);
    const words = typed.split(/\s+/);
    const found = collectLeaves(this.choices).filter(c =>
      words.every(w => `${c.id} ${c.label}`.toLowerCase().includes(w)),
    );
    // 書き終えた名前ひとつだけなら、もう手助けは要らない
    this.show(found.length === 1 && found[0].id.toLowerCase() === typed ? [] : found);
  }
  private show(list: Choice[]): void {
    this.close();
    if (!list.length) return;
    this.root.replaceChildren(...this.buildRows(list, this.root.id));
    this.root.showPopover();
    this.root.scrollTop = 0;
    this.field.ariaExpanded = 'true';
    this.settle();
    const now = this.writes ? null : this.root.querySelector<HTMLElement>('[aria-current]');
    if (now) this.go(now);
  }
  private buildRows(list: Choice[], above: string): HTMLElement[] {
    return list.map((c, i) => {
      const li = el('li', '', el('span', '', c.label));
      li.id = `${above}-${i}`;
      li.role = this.writes ? 'treeitem' : 'option';
      if (this.field.value && holds(c, this.field.value.trim())) li.ariaCurrent = 'true';
      this.meant.set(li, c);
      if (c.kids.length) {
        const sub = el('ul', 'nest', ...this.buildRows(c.kids, li.id));
        sub.popover = 'manual';
        sub.role = 'group';
        li.ariaExpanded = 'false';
        li.append(sub);
      }
      return li;
    });
  }

  /* ---------- 選ぶ ---------- */

  /** li へ移る。wide なら、その続きも開く。通り道のほかの続きは閉じる */
  private go(li: HTMLElement, wide = false): void {
    clearTimeout(this.slope);
    const own = li.querySelector<HTMLElement>(':scope > ul');
    for (const sub of this.root.querySelectorAll<HTMLElement>(':popover-open'))
      if (!sub.contains(li) && !(wide && sub === own)) sub.hidePopover();
    this.at?.removeAttribute('aria-selected');
    this.at = li;
    li.ariaSelected = 'true';
    this.field.setAttribute('aria-activedescendant', li.id);
    if (wide) own?.showPopover();
    for (const x of this.root.querySelectorAll<HTMLElement>('[aria-expanded]'))
      x.ariaExpanded = String(!!x.querySelector(':scope > :popover-open'));
    li.scrollIntoView({ block: 'nearest' });
    this.settle();
  }
  /** 中のあるものは続きを開き、なければ欄へ書く */
  private take(li: HTMLElement, shut = false): void {
    const c = this.meant.get(li);
    if (!c) return;
    if (c.kids.length) return this.go(li, !shut);
    this.field.value = c.id;
    this.close();
    this.onPick();
  }

  private hover(e: PointerEvent): void {
    const li = findClosest(e, 'li');
    if (isFinger(e) || !li) return;
    clearTimeout(this.slope);
    const sub = li.parentElement?.querySelector(':scope > li > :popover-open');
    if (li === this.at && (sub?.parentElement === li || li.ariaExpanded === null)) return;
    // 開いている続きの側へ動いている間は、通りすぎるだけかもしれない
    const side = sub && sub.parentElement !== li ? sub.getBoundingClientRect().left - e.clientX : 0;
    if (side * e.movementX > 0) this.slope = window.setTimeout(() => this.go(li, true), SLOPE);
    else this.go(li, true);
  }

  private handleKey(e: KeyboardEvent): void {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const { at, open } = this;
    const useKey = (): boolean => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') return this.step(e.key === 'ArrowDown' ? 1 : -1);
      if (e.key === 'Escape' && open) return (this.close(), true);
      if (!this.writes && /^(Enter| )$/.test(e.key)) return (at ? this.take(at) : this.toggle(), true);
      if (!this.writes && e.key.length === 1) return this.leap(e.key);
      if (!at) return false; // まだ選び始めていなければ、左右も Enter も欄のもの
      if (at.ariaExpanded !== null && (e.key === 'ArrowRight' || e.key === 'Enter'))
        return (this.go(at, true), this.step(1, at));
      if (e.key === 'Enter') return (this.take(at), true);
      const up = at.parentElement?.closest('li');
      if (e.key === 'ArrowLeft' && up) return (this.go(up), true);
      return false;
    };
    if (!useKey()) return;
    e.preventDefault();
    e.stopPropagation();
  }
  /** 同じ段の次へ移る。閉じていれば開く。into を渡すと、その続きの先頭へ入る */
  private step(by: number, into?: HTMLElement): boolean {
    const { open } = this;
    if (!open) this.show(this.choices);
    if (!open && this.at) return true; // 開いたときに、いまのものを選んである
    const box = into ? into.querySelector(':scope > ul') : (this.at?.parentElement ?? this.root);
    const rows = [...(box?.children ?? [])] as HTMLElement[];
    if (!rows.length) return false;
    const now = into || !this.at ? (by > 0 ? -1 : 0) : rows.indexOf(this.at);
    this.go(rows[(now + by + rows.length) % rows.length]);
    return true;
  }

  /** 押す欄で打った文字から始まる、次の項目へ移る */
  private leap(letter: string): boolean {
    if (!this.open) this.show(this.choices);
    const rows = [...this.root.children] as HTMLElement[];
    const from = this.at ? rows.indexOf(this.at) + 1 : 0;
    const next = [...rows.slice(from), ...rows.slice(0, from)].find(li =>
      li.textContent.toLowerCase().startsWith(letter.toLowerCase()),
    );
    if (next) this.go(next);
    return true;
  }

  /* ---------- 置き場所 ---------- */

  private settle(): void {
    if (!this.open) return;
    const f = this.field.getBoundingClientRect();
    const below = innerHeight - f.bottom - EDGE;
    const above = f.top - EDGE;
    const { root } = this;
    const down = Math.min(root.scrollHeight + 2 * getBorder(root), ROOM) <= below || below >= above;
    // スクロールは 1px 刻みなので、端数があると、選んだ行の端が欠ける
    root.style.maxHeight = `${Math.floor(down ? below : above)}px`;
    root.style.minWidth = `${this.root.querySelector('ul') ? 0 : f.width}px`;
    put(root, f.left, down ? f.bottom - getBorder(root) : f.top - root.offsetHeight + getBorder(root));
    for (const sub of root.querySelectorAll<HTMLElement>(':popover-open')) putBeside(sub);
  }
}

const getBorder = (box: HTMLElement) => box.clientLeft; // 枠の太さ。隣り合う枠を、一本に重ねる
function put(box: HTMLElement, x: number, y: number): void {
  box.style.left = `${Math.max(EDGE, Math.min(x, innerWidth - box.offsetWidth - EDGE))}px`;
  box.style.top = `${Math.max(EDGE, Math.min(y, innerHeight - box.offsetHeight - EDGE))}px`;
}
/** 続きを、項目の右に置く。入らなければ左。どちらにも入らない狭い画面では、項目のすぐ下に重ねる */
function putBeside(sub: HTMLElement): void {
  const li = sub.parentElement;
  const box = li?.parentElement;
  if (!li || !box) return;
  const row = li.getBoundingClientRect();
  const from = box.getBoundingClientRect();
  const w = sub.offsetWidth;
  const sides: [name: string, x: number, fits: boolean][] = [
    ['right', from.right - getBorder(sub), from.right - getBorder(sub) + w <= innerWidth - EDGE],
    ['left', from.left + getBorder(sub) - w, from.left + getBorder(sub) - w >= EDGE],
  ];
  // 左へ開いた続きの、そのまた続きは、左へ。戻ると、もとの一覧に重なる
  const [side, x] = (box.dataset.side === 'left' ? sides.toReversed() : sides).find(s => s[2]) ?? [
    'under',
    from.left + row.height,
  ];
  sub.dataset.side = side;
  put(sub, x, side === 'under' ? row.bottom : row.top - getBorder(sub));
}
