// 磁石で寄せている文の下書き。Keep を押すと変わる行を、コードのその文のすぐ下に重ねて出す。曲の文字には触らない。
// 戻す・残すのボタンも、その右端に付く。その文の下に出せないとき(ほかのファイルを開いている、送って見えない、
// 重ねると書いている行が隠れる)は、コードの下端に出す。
// 下書きは、その場で書き直せる。変わる行だけを出していても、書く間は文の全体を出す。
// 打つ手が止まると鳴り、鳴らせない書きかけの間は、前の音のまま待つ。

import { type Take, type Where, placeTake, splice } from './ask.ts';
import { $, el } from './dom.ts';
import type { Editor, Span } from './editor.ts';
import type { Field } from './hints.ts';
import { findOffset, getRect, select, getSelected, swap } from './inline.ts';

/** 差し替わる所。at はその文の終わり、from は変わる最初の行の頭で、そこから at までが was から now に替わる */
export interface Change {
  from: number;
  at: number;
  was: string;
  now: string;
}
/** src の中で、take を入れると変わる行。変わらなければ null */
export function makeChange(src: string, take: Pick<Take, 'name' | 'code'>, after: number | null = null): Change | null {
  const [from, at, put] = placeTake(src, take, { after });
  const old = src.slice(from, at);
  if (!old) return { from: at, at, was: '', now: put.replace(/^\n/, '') };
  if (old === put) return null;
  const a = old.split('\n');
  const b = put.split('\n');
  const k = a.findIndex((row, i) => row !== b[i]);
  const same = k < 0 ? a.length : k;
  const head = a.slice(0, same).join('\n').length + (same && same < a.length ? 1 : 0);
  return { from: from + head, at, was: old.slice(head), now: b.slice(same).join('\n') };
}

const splitWords = (s: string) => s.match(/\s+|[\p{L}\p{N}_.~-]+|[^\s\p{L}\p{N}]/gu) ?? [];
interface Part {
  text: string;
  fresh: boolean;
}
/** now を、was にもある所と、新しい所(fresh)に分ける */
export function compareWords(was: string, now: string): Part[] {
  const a = splitWords(was).filter(w => w.trim());
  const b = splitWords(now);
  const solid = b.flatMap((w, j) => (w.trim() ? [j] : []));
  const same = Array.from({ length: a.length + 1 }, () => new Uint16Array(solid.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = solid.length - 1; j >= 0; j--)
      same[i][j] = a[i] === b[solid[j]] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  const kept = new Set<number>();
  for (let i = 0, j = 0; i < a.length && j < solid.length;) {
    if (a[i] === b[solid[j]]) {
      kept.add(solid[j]);
      i++;
      j++;
    } else if (same[i + 1][j] >= same[i][j + 1]) i++;
    else j++;
  }
  const out: Part[] = [];
  for (const [j, text] of b.entries()) {
    const last = out.at(-1);
    const fresh = text.trim() ? !kept.has(j) : !!last?.fresh;
    if (last?.fresh === fresh) last.text += text;
    else out.push({ text, fresh });
  }
  return out;
}

/** 一行ずつの箱にする。途中まで寄せた文は案を丸ごと含んで長いので、割合と頭だけが見えるように一段に収める */
function buildRows(parts: Part[]): HTMLElement[] {
  const rows: (HTMLElement | string)[][] = [[]];
  for (const { text, fresh } of parts)
    for (const s of text.split(/(?<=\n)/)) {
      rows[rows.length - 1].push(fresh ? el('mark', '', s) : s);
      if (s.endsWith('\n')) rows.push([]);
    }
  return rows.map(kids => {
    const row = el('span', 'row', ...kids);
    row.classList.toggle('clip', /^\s*\| toward /.test(row.textContent));
    return row;
  });
}

interface Hooks {
  /** main の文字 src の中での、差し込む場所 */
  adjustWhere: (src: string, where: Where) => Where;
  /** 鳴っている曲の文字 */
  getBase: () => string;
  /** 入力欄より先にキーを受け取る。使ったら true */
  handleKey: (e: KeyboardEvent) => boolean;
  /** 書き直した文を鳴らす。鳴らせなければ、その理由を返す */
  edit: (code: string) => string | null;
  /** 残せるかどうか(stuck)が変わったかもしれない */
  onCheck: () => void;
  /** 書き始めた */
  onBegin: () => void;
  /** 書き終えた */
  onEdit: () => void;
  /** 書きかけのまま、Ctrl+Enter で残す */
  keep: () => void;
  say: (text: string) => void;
}

const PAUSE = 300; // 打つ手がこれだけ止まったら鳴らす(ミリ秒)
/** 手で書いている文字 */
interface Hand {
  /** この文字が表す案の文。まだ確かめていなければ、書き始める前の文 */
  code: string;
  /** まだ鳴らしていない変更があるか */
  late: boolean;
  /** 鳴らせない理由 */
  fault: string | null;
}
/** いま出しているもの */
interface Shown {
  take: Pick<Take, 'name' | 'code'>;
  where: Where;
}

export class Draft {
  private readonly box = $('pull');
  private readonly line = el('code', 'line');
  private readonly sheet = $('paint').parentElement ?? $('editor');
  private readonly editor: Editor;
  private readonly hooks: Hooks;
  private shown: Shown | null = null;
  /** 下端に出しているときの高さ。文の下なら 0 */
  private tall = 0;
  private hand: Hand | null = null;
  private timer = 0;
  /** 書き直した文を渡している途中 */
  private editing = false;
  /** 変わる行だけでなく、文の全体を出しているか */
  private whole = false;

  constructor(editor: Editor, hooks: Hooks) {
    this.editor = editor;
    this.hooks = hooks;
    this.box.append(this.line);
    // 下に隠れた文字へ、押した所が抜けないようにする。書いている所の焦点は奪わない
    this.box.addEventListener('mousedown', e => {
      if (!this.line.contains(e.target as Node)) e.preventDefault();
    });
    this.write();
    document.addEventListener('selectionchange', () => {
      // 下端に出した下書きの裏で、書いている行を見失わない。手で送っている間は逆らわない
      if (this.place() && this.tall) this.editor.clear();
    });
    // 狭い画面の早見表は、コードを隠す
    new MutationObserver(() => this.place()).observe($('ref'), { attributeFilter: ['hidden'] });
    $('editor').addEventListener('scroll', () => this.place(), { passive: true });
    new ResizeObserver(() => this.place()).observe(this.sheet);
  }

  /** 下書きを、その場で書き直せるようにする */
  private write(): void {
    const { line } = this;
    line.spellcheck = false;
    line.setAttribute('contenteditable', 'plaintext-only');
    line.setAttribute('role', 'textbox');
    line.setAttribute('aria-multiline', 'true');
    line.setAttribute('aria-label', 'Edit this before you keep it');
    // 押した所にカーソルが入ってから広げる
    line.addEventListener('focus', () => {
      this.hooks.onBegin();
      setTimeout(() => this.widen());
    });
    line.addEventListener('input', e => {
      this.hand = { code: this.shown?.take.code ?? '', late: true, fault: this.hand?.fault ?? null };
      clearTimeout(this.timer);
      // 変換の途中の文字は鳴らさない。決まったときに、もう一度知らせが来る
      if (!(e as InputEvent).isComposing) this.timer = window.setTimeout(() => this.flush(), PAUSE);
    });
    line.addEventListener('compositionend', () => {
      if (this.hand?.late) this.timer = window.setTimeout(() => this.flush(), PAUSE);
    });
    line.addEventListener('blur', () => {
      this.flush();
      if (this.hand && !this.hand.fault) {
        this.hand = null;
        this.hooks.onEdit();
      }
      this.place();
    });
    line.addEventListener('keydown', e => {
      this.widen(); // 押した直後に打たれても、広げてから受け取る
      if (e.isComposing) return;
      if (this.hooks.handleKey(e)) {
        e.preventDefault();
        e.stopPropagation();
      } else if (e.key === 'Escape') {
        // 鳴らせない書きかけは捨てて、最後に鳴った文に戻す
        e.preventDefault();
        e.stopPropagation();
        this.flush();
        if (this.hand?.fault) this.forget();
        this.box.querySelector<HTMLElement>('.keep')?.focus({ preventScroll: true });
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        this.flush();
        this.hooks.keep();
      }
    });
    // Keep は、打ったばかりの文字を鳴らすのを待たずに押せる
    this.box.addEventListener('click', () => this.flush(), true);
  }
  /** 打った文字を、待たずに鳴らす */
  private flush(): void {
    clearTimeout(this.timer);
    const { hand } = this;
    if (!hand?.late) return;
    hand.late = false;
    hand.fault = null; // edit の中から、残せるかを尋ねられる
    this.editing = true;
    hand.fault = this.hooks.edit(this.line.textContent);
    this.editing = false;
    hand.code = this.shown?.take.code ?? '';
    this.line.classList.toggle('bad', !!hand.fault);
    this.hooks.onCheck();
    if (hand.fault) this.hooks.say(hand.fault);
  }
  /** 書きかけを捨てて、いま鳴っている文に戻す */
  private forget(): void {
    clearTimeout(this.timer);
    this.hand = null;
    this.line.classList.remove('bad');
    delete this.line.dataset.was;
    this.place();
    this.hooks.onCheck();
  }
  /** 書いている途中か。鳴らせない書きかけを残して離れている間も含む */
  get writing(): boolean {
    return !!this.shown && (this.focused || !!this.hand);
  }
  /** 鳴らせない書きかけか */
  get stuck(): boolean {
    return !!this.hand?.fault;
  }
  /** 書き始めたら、文の全体を出す。カーソルは同じ文字の所に残す */
  private widen(): void {
    const { line, shown, head } = this;
    if (this.whole || !shown || !this.focused) return;
    const end = line.textContent.length;
    const [from, to] = getSelected(line) ?? [end, end];
    this.whole = true;
    this.fill();
    select(line, [Math.max(0, from + head), Math.max(0, to + head)]);
    this.settle();
  }
  private fill(): void {
    const { shown } = this;
    if (!shown) return;
    const src = this.editor.read('main');
    const [from, at] = placeTake(src, shown.take, this.hooks.adjustWhere(src, { after: shown.where.after }));
    const parts = compareWords(src.slice(from, at), shown.take.code);
    this.line.replaceChildren(...parts.map(p => (p.fresh ? el('mark', '', p.text) : p.text)));
  }
  /** 出している文字の前に、省いた文字がいくつあるか。消音の印まで出していれば -1 */
  private get head(): number {
    return this.whole || !this.shown ? 0 : this.shown.take.code.length - this.line.textContent.length;
  }
  /** 曲の中に、この文が入ったときの文字。shift は、その中で文が始まる位置 */
  private get filled(): { text: string; shift: number } {
    const src = this.hooks.getBase();
    if (!this.shown) return { text: src, shift: 0 };
    const { take, where } = this.shown;
    const code = this.whole ? this.line.textContent : take.code;
    const put = placeTake(src, { name: take.name, code }, { after: where.after });
    return { text: splice(src, put), shift: put[0] + put[2].length - code.length };
  }
  /** 説明と候補を出すための、下書きの見え方。位置は、曲の中に入ったものとして数える */
  get field(): Field {
    const { line } = this;
    const getStart = () => this.filled.shift + this.head;
    const getFilled = () => this.filled;
    return {
      area: line,
      get text() {
        return getFilled().text;
      },
      get sel(): Span {
        const d = getStart();
        const [a, b] = getSelected(line) ?? [0, 0];
        return [a + d, b + d];
      },
      getOffsetAt: (x, y) => {
        const i = findOffset(line, x, y);
        return i === null ? null : i + getStart();
      },
      getRect: (a, b, pos = a) => {
        const d = getStart();
        const n = line.textContent.length;
        return pos < d || pos > d + n ? null : getRect(line, Math.max(0, a - d), Math.min(n, b - d), pos - d);
      },
      replace: (a, b, text, [c, d]) => {
        const k = getStart();
        swap(line, a - k, b - k, text, [c - k, d - k]);
      },
    };
  }

  /** take を出す。null ならしまう。出し始めに、その文が見えていなければ送る */
  show(take: Shown['take'] | null, where: Where = {}): void {
    const first = !this.shown;
    this.shown = take && { take, where };
    // ほかの案に替わったか、しまわれたら、書きかけは終わり
    if (this.hand && !this.editing && take?.code !== this.hand.code) {
      clearTimeout(this.timer);
      this.hand = null;
      this.line.classList.remove('bad');
      delete this.line.dataset.was;
    }
    const c = this.place();
    if (!first || !c || !take) return;
    this.look(take.name, where);
    this.place();
  }
  /** トラックの文か、新しいパートを差し込む所が見えるように送る */
  look(name: string, where: Where = {}): void {
    if (this.editor.path !== 'main') return;
    const src = this.editor.text;
    const { after } = this.hooks.adjustWhere(src, where);
    const [from, to] = placeTake(src, { name, code: '' }, { after });
    this.editor.look(from, to);
  }

  /** 伸びた下書きの終わりまで見えるように送る */
  settle(): void {
    if (!this.place() || this.tall) return;
    const { offsetTop, offsetHeight } = this.box;
    this.editor.stretch([offsetTop, offsetTop + offsetHeight]);
  }

  /** 文字や画面の幅が変わっても、その文に付いていく */
  place(): Change | null {
    const { box, editor, shown } = this;
    const src = shown && editor.read('main');
    const c = shown && src !== null ? this.findSeen(src, shown) : null;
    box.classList.toggle('on', !!c);
    const here = editor.path === 'main';
    editor.mark('old', c && here ? [[c.from, c.at]] : []);
    if (!c) {
      this.reserve(0);
      return null;
    }
    if (this.whole && !this.focused && !this.hand) {
      this.whole = false;
      delete this.line.dataset.was;
    }
    if (this.hand) {
      // 書いている文字には触らない
    } else if (this.whole) {
      if (shown && this.line.textContent !== shown.take.code) this.fill();
    } else if (this.line.textContent !== c.now || this.line.dataset.was !== c.was) {
      this.line.dataset.was = c.was;
      this.line.replaceChildren(...buildRows(compareWords(c.was, c.now)));
    }
    const top = here ? editor.getFoot(c.at) : 0;
    box.style.top = `${top}px`;
    // 書いている間に移すと焦点が外れるので、その場に留める
    if (here && this.focused) {
      if (this.tall) this.reserve(box.offsetHeight);
      return c;
    }
    const hidden = getComputedStyle($('desk')).visibility === 'hidden';
    this.pin(!here || hidden || this.covers(top) || !editor.shows(top, this.tall));
    return c;
  }
  /** 下書きに文字を書いているか */
  private get focused(): boolean {
    return document.activeElement === this.line;
  }
  /** 差し替わる所。書いている途中で元の文と同じになっても、しまわずに待つ */
  private findSeen(src: string, { take, where }: Shown): Change | null {
    const { after } = this.hooks.adjustWhere(src, where);
    const c = makeChange(src, take, after);
    if (c || !this.focused) return c;
    const [from, at] = placeTake(src, take, { after });
    return { from: at, at, was: src.slice(from, at), now: take.code };
  }
  /** top に重ねると、書いている行が隠れる */
  private covers(top: number): boolean {
    const caret = this.editor.caretRow;
    return !!caret && caret[0] < top + this.box.scrollHeight - 1 && caret[1] > top + 1;
  }
  /** コードの下端に出すか、文の下に重ねるか。移すと中のボタンの焦点が外れるので、替わるときだけ移す */
  private pin(on: boolean): void {
    const home = on ? $('desk') : this.sheet;
    this.box.classList.toggle('pinned', on);
    if (this.box.parentElement !== home) {
      if (on) $('foot').before(this.box);
      else home.append(this.box);
    }
    this.reserve(on ? this.box.offsetHeight : 0);
  }
  /** 下端に重なる高さを、コードと早見表の送りに伝える */
  private reserve(tall: number): void {
    if (tall === this.tall) return;
    this.tall = tall;
    $('halves').style.setProperty('--pin', `${tall}px`);
  }
}
