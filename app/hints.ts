// 入力欄に重ねる手助け: 言葉の説明の札と、Suggestions。中身は src/lang/assist.js が決める。

import { describe, complete } from '../src/lang/assist.ts';
import { tr, toJa } from './say.ts';

const REST = 220; // 説明を出すまで、ポインタを止めておく時間(ミリ秒)

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export class Hints {
  /** analysis() は、いまの文字を調べた結果を返す。issuesAt(pos) は、その位置の誤りと注意。bring(場所) は import の行を足す */
  constructor(editor, { analysis, issuesAt, bring }) {
    Object.assign(this, { editor, analysis, issuesAt, bring, items: [], pick: -1, open: false });
    this.card = document.body.appendChild(el('div', 'card'));
    this.card.hidden = true;
    this.card.setAttribute('role', 'tooltip');
    this.list = document.body.appendChild(el('ul', 'offers'));
    this.list.hidden = true;
    this.list.id = 'offers';
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', 'Suggestions');
    const { area } = editor;
    const box = area.closest('#editor');
    area.setAttribute('aria-autocomplete', 'list');
    area.setAttribute('aria-controls', 'offers');
    area.addEventListener('pointermove', e => this.hover(e));
    area.addEventListener('pointerleave', () => this.unhover());
    area.addEventListener('pointerdown', () => {
      this.unhover();
      this.close();
    });
    area.addEventListener('blur', () => this.close());
    area.addEventListener('input', e => this.input(e));
    area.addEventListener('compositionend', () => this.offer());
    area.addEventListener('keyup', e => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) this.close();
    });
    box.addEventListener('scroll', () => {
      this.unhover();
      this.close();
    });
    addEventListener('resize', () => {
      this.unhover();
      this.close();
    });
    // mousedown で入力欄のフォーカスを奪わない
    this.list.addEventListener('mousedown', e => e.preventDefault());
    this.list.addEventListener('click', e => {
      const li = e.target.closest('li');
      if (li) this.accept([...this.list.children].indexOf(li));
    });
  }

  /* ---------- 説明 ---------- */

  hover(e) {
    if (e.pointerType === 'touch' || e.buttons || e.altKey || this.open) return this.unhover();
    const { clientX: x, clientY: y } = e;
    if (this.under && x >= this.under.left && x <= this.under.right && y >= this.under.top && y <= this.under.bottom)
      return;
    this.unhover();
    this.timer = setTimeout(() => {
      const pos = this.editor.offsetAt(x, y);
      if (pos !== null) this.explain(pos);
    }, REST);
  }
  unhover() {
    clearTimeout(this.timer);
    this.under = null;
    this.card.hidden = true;
  }

  explain(pos) {
    const issues = this.issuesAt(pos);
    const c = describe(this.analysis(), pos);
    if (!c && !issues.length) return;
    const rect = this.editor.rectOf(...(c ? [c.from, c.to] : [issues[0].from, issues[0].to]), pos);
    if (!rect) return;
    this.card.replaceChildren(
      ...issues.map(i => el('p', i.bad ? 'bad' : 'warn', tr(i.message))),
      ...(c ? body(c) : []),
    );
    this.card.hidden = false;
    this.under = rect;
    place(this.card, rect);
  }

  /* ---------- 候補 ---------- */

  input(e) {
    this.unhover();
    if (e.isComposing) return this.close();
    // 手で打っていない変更では出さない
    if (!['insertText', 'deleteContentBackward', 'insertFromComposition'].includes(e.inputType)) return this.close();
    this.offer();
  }

  offer(asked = false) {
    const { area } = this.editor;
    const pos = area.selectionStart;
    if (pos !== area.selectionEnd) return this.close();
    const c = complete(this.analysis(), pos, toJa);
    const typed = c && pos > c.from;
    if (!c || (!typed && !asked && !c.eager)) return this.close();
    // 打ち終わった言葉ひとつだけなら、もう手助けは要らない
    if (!asked && c.items.length === 1 && c.items[0].label === area.value.slice(c.from, c.to)) return this.close();
    Object.assign(this, { found: c, items: c.items.slice(0, 60), pick: 0, moved: asked, typed, open: true });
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
    place(this.list, this.editor.rectOf(c.from, Math.max(c.from + 1, pos), c.from));
  }

  select(i) {
    const n = this.items.length;
    this.pick = (i + n) % n;
    [...this.list.children].forEach((li, k) => li.setAttribute('aria-selected', k === this.pick));
    this.list.children[this.pick].scrollIntoView({ block: 'nearest' });
    this.editor.area.setAttribute('aria-activedescendant', `offer-${this.pick}`);
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.list.hidden = true;
    this.editor.area.removeAttribute('aria-activedescendant');
  }

  accept(i = this.pick) {
    const it = this.items[i];
    const { from, to } = this.found;
    const at = from + it.caret;
    this.close();
    this.editor.replace(from, to, it.insert, [at, at]);
    if (it.bring) this.bring(it.bring);
    if (/[ (]$/.test(it.insert.slice(0, it.caret))) this.offer(); // duck のように、続けて選べるものがある
  }

  /** 入力欄より先にキーを受け取る。使ったら true */
  key(e) {
    if (e.isComposing) return false;
    if (e.ctrlKey && e.key === ' ') {
      this.offer(true);
      return true;
    }
    if (e.key === 'Escape' && (this.open || !this.card.hidden)) {
      this.close();
      this.unhover();
      return true;
    }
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
      const done = this.items.some(it => it.label === this.editor.text.slice(this.found.from, this.found.to));
      if (this.moved || (this.typed && !done)) {
        this.accept();
        return true;
      }
      this.close();
    }
    return false;
  }
}

function body(c) {
  const head = el('div', 'what');
  const title = el('b');
  // at は、いま指している引数
  const cut = c.at ? new RegExp(`(?<=[(, ])${c.at}(?=[=,)])`).exec(c.title) : null;
  if (cut) title.append(c.title.slice(0, cut.index), el('mark', '', c.at), c.title.slice(cut.index + c.at.length));
  else title.textContent = c.title;
  head.append(title, el('i', '', tr(c.kind)));
  const out = [head];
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
function place(box, r) {
  if (!r) return;
  box.style.left = '0';
  box.style.top = '0';
  box.style.maxHeight = '';
  const w = box.offsetWidth;
  const h = box.offsetHeight;
  const below = innerHeight - r.bottom - 12;
  const above = r.top - 12;
  const down = h <= below || below >= above;
  box.style.maxHeight = `${Math.max(120, Math.min(parseFloat(getComputedStyle(box).maxHeight) || Infinity, down ? below : above))}px`;
  box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  box.style.top = `${down ? r.bottom + 4 : Math.max(8, r.top - Math.min(h, above) - 4)}px`;
}
