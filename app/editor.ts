// 透明な textarea の下に、同じ字組の文字を敷いて色を付ける。
// 入力と日本語変換はブラウザ本来のものがそのまま働く。
// 開けるのは一度に 1 ファイル。文字・取り消しの記録・カーソルは、ファイル(page)ごとに持つ。
// ブラウザの取り消しはページ全体で一つなので、別のファイルの変更まで戻ってしまう。だから使わない。

import { findDifference } from './diff.ts';

/** 文字の範囲 [始め, 終わり) */
export type Span = [from: number, to: number];
/** 書き換えの大きさ。from の所で del 文字が消え、ins 文字が入った */
export interface Edit {
  from: number;
  del: number;
  ins: number;
}
/** 色や線の種類 */
const INKS = [
  'comment',
  'number',
  'pipe',
  'verb',
  'head',
  'key',
  'warn',
  'error',
  'active',
  'old',
  'found',
  'spot',
] as const;
type Ink = (typeof INKS)[number];
/** 書き換えの由来。scrub は数字をつまんだとき、put は画面の操作 */
type Origin = 'type' | 'scrub' | 'put';
/** 取り消せる書き換え 1 つ。out が消えた文字、in が入った文字 */
interface Step {
  from: number;
  out: string;
  in: string;
  kind: Origin;
  at: number;
}
/** ファイル 1 つの、文字・取り消しの記録・カーソル・送り位置。cut は、次の入力を前とまとめない */
export interface Page {
  text: string;
  undo: Step[];
  redo: Step[];
  sel: Span;
  top: number;
  cut?: boolean;
}
/** 文字の中の数字 */
interface Figure {
  from: number;
  text: string;
}
interface Hooks {
  /** 離れた所をまとめて書き換えたときは、いくつかに分かれる */
  onEdit: (edits: Edit[], path: string) => void;
  /** 数字を動かした */
  onScrub: () => void;
  /** 入力欄より先にキーを受け取る。使ったら true */
  onKey: (e: KeyboardEvent) => boolean;
}

const TOKENS: [kind: Ink, re: RegExp][] = [
  ['comment', /(?:^|(?<=\s))#[^\n]*/gu],
  [
    'key',
    /^(?:tempo|meter|scale|echo|room|master|synth|fn|fx|import|scene|song)\b|(?<=^import\b[^\n#]*\s)from(?=\s)|(?<![\p{L}\p{N}_])(?:self|in)(?![\p{L}\p{N}_])/gmu,
  ],
  ['head', /^[-!]?[\p{L}_][\p{L}\p{N}_]*(?=[ \t]*:)/gmu],
  ['verb', /(?<=\|\s*)[\p{L}_][\p{L}\p{N}_]*|(?<=\s\()[\p{L}_][\p{L}\p{N}_]*(?=\)|\s+(?:[^\s<>*/+-]|-\d))/gu],
  ['pipe', /\|/gu],
  ['number', /(?<![\p{L}\p{N}_#])-?\d+(?:\.\d+)?/gu],
];
const NUMBER = /(?<![\p{L}\p{N}_#.])-?\d+(?:\.\d+)?|(?<![\p{L}\p{N}_#.])-?\.\d+/gu;

const PAUSE = 700; // これより間が空いたら、取り消しの区切りにする(ミリ秒)
const DEPTH = 500;
const makeBlank = (text: string): Page => ({ text, undo: [], redo: [], sel: [0, 0], top: 0 });

const ISSUES = ['error', 'warn'] as const;
/** null なら空、そうでなければ一つだけの並び */
const toList = <T>(x: T | null): T[] => (x === null ? [] : [x]);

export class Editor {
  readonly area: HTMLTextAreaElement;
  private readonly paint: HTMLElement;
  private readonly hooks: Hooks;
  private readonly node: Text;
  private readonly canPaint: boolean;
  /** canPaint でなければ空 */
  private readonly marks = {} as Record<Ink, Highlight>;
  private issues: { error: Span[]; warn: Span[] } = { error: [], warn: [] };
  readonly pages = new Map<string, Page>([['main', makeBlank('')]]);
  /** 開いているファイル */
  path = 'main';
  /** 画面に映してある文字 */
  private last = '';
  private snap: Map<string, string> | null = null;
  /** 日本語変換の途中 */
  private composing = false;
  /** 取り消しややり直しの途中 */
  private travel = false;
  /** つまんで動かしている数字 */
  private held: Figure | null = null;
  /** 検索の一致を選んでいる */
  private spotted = false;
  /** 次の Tab で欄の外へ出る */
  private leave = false;
  constructor(area: HTMLTextAreaElement, paint: HTMLElement, hooks: Hooks) {
    this.area = area;
    this.paint = paint;
    this.hooks = hooks;
    this.node = paint.appendChild(document.createTextNode(''));
    this.canPaint = 'highlights' in CSS && typeof Highlight === 'function';
    document.documentElement.classList.toggle('nohl', !this.canPaint);
    if (this.canPaint)
      for (const k of INKS) {
        this.marks[k] = new Highlight();
        CSS.highlights.set(k, this.marks[k]);
      }
    if (this.canPaint) {
      this.marks.comment.priority = 5;
      this.marks.found.priority = 6;
      this.marks.old.priority = 7;
      this.marks.error.priority = 8;
      this.marks.active.priority = 9;
      this.marks.spot.priority = 10;
    }
    area.addEventListener('input', () => this.sync('type'));
    area.addEventListener('compositionstart', () => {
      this.composing = true;
      this.page.cut = true;
    });
    area.addEventListener('compositionend', () => {
      this.composing = false;
      this.page.cut = true;
    });
    area.addEventListener('beforeinput', e => {
      if (e.inputType.startsWith('history')) {
        e.preventDefault();
        this[e.inputType === 'historyUndo' ? 'undo' : 'redo']();
      }
    });
    area.addEventListener('keydown', e => this.handleKey(e));
    this.bindScrub();
  }

  /** 開いているファイルの文字 */
  get text(): string {
    return this.area.value;
  }
  /** 選んでいる範囲。カーソルなら両端が同じ */
  get sel(): Span {
    return [this.area.selectionStart, this.area.selectionEnd];
  }
  private get page(): Page {
    return this.getPage(this.path);
  }
  /** path のファイル。なければ、呼んだ側の間違い */
  getPage(path: string): Page {
    const page = this.pages.get(path);
    if (!page) throw new Error(`There is no file ${path}`);
    return page;
  }
  /** 送りの付いた枠 */
  private get box(): HTMLElement {
    return this.area.closest<HTMLElement>('#editor') ?? this.area;
  }
  read(path: string): string {
    return path === this.path ? this.area.value : (this.pages.get(path)?.text ?? '');
  }
  /** main のほかのファイル。中身が変わるまで、同じ Map を返す */
  get files(): Map<string, string> {
    return (this.snap ??= new Map(
      [...this.pages.keys()]
        .filter(p => p !== 'main')
        .sort()
        .map(p => [p, this.read(p)]),
    ));
  }

  add(path: string, text: string): void {
    this.pages.set(path, makeBlank(text));
    if (path === this.path) this.show();
    if (path !== 'main') this.snap = null;
  }
  drop(path: string): Page {
    const page = this.getPage(path);
    if (path === this.path) this.open('main');
    page.text = this.read(path);
    this.pages.delete(path);
    this.snap = null;
    return page;
  }
  rename(from: string, to: string): void {
    const page = this.getPage(from);
    this.pages.delete(from);
    this.pages.set(to, page);
    if (this.path === from) this.path = to;
    this.snap = null;
  }

  open(path: string): void {
    if (path === this.path || !this.pages.has(path)) return;
    const was = this.page;
    const { box } = this;
    was.text = this.area.value;
    was.sel = [this.area.selectionStart, this.area.selectionEnd];
    was.top = box.scrollTop;
    was.cut = true;
    this.path = path;
    this.show();
    this.area.setSelectionRange(...this.page.sel);
    box.scrollTop = this.page.top;
  }
  private show(): void {
    this.last = this.area.value = this.page.text;
    this.issues = { error: [], warn: [] };
    this.mark('active', []);
    this.mark('old', []);
    this.mark('found', []);
    this.mark('spot', []);
    this.sync();
  }

  /** 開いていないファイルも書き換えられる。sel を渡さなければ、カーソルは元の文字の所に残る */
  write(path: string, from: number, to: number, s: string): void {
    if (path === this.path) {
      this.replace(from, to, s, null);
      return;
    }
    const page = this.getPage(path);
    const out = page.text.slice(from, to);
    page.text = page.text.slice(0, from) + s + page.text.slice(to);
    const keep = (x: number) => (x <= from ? x : x >= to ? x + s.length - (to - from) : from);
    page.sel = [keep(page.sel[0]), keep(page.sel[1])];
    this.log(page, { from, out, in: s }, 'put');
    this.tell([{ from, del: to - from, ins: s.length }], path);
  }
  private tell(edits: Edit[], path: string): void {
    if (path !== 'main') this.snap = null;
    this.hooks.onEdit(edits, path);
  }

  /** 取り消しの記録。続けて打った文字や、つまんで動かした数字は、一つにまとめる */
  private log(page: Page, e: Omit<Step, 'kind' | 'at'>, kind: Origin): void {
    if (this.travel) return;
    const last = page.undo.at(-1);
    const now = Date.now();
    const f = e.from;
    const end = f + e.out.length;
    const near = last && last.kind === kind && kind !== 'put' && (this.composing || now - last.at < PAUSE) && !page.cut;
    page.redo = [];
    page.cut = false;
    if (
      near &&
      f >= last.from &&
      end <= last.from + last.in.length &&
      !(kind === 'type' && !this.composing && /\s$/.test(last.in) && /^\S/.test(e.in))
    ) {
      const i = f - last.from;
      Object.assign(last, { in: last.in.slice(0, i) + e.in + last.in.slice(i + e.out.length), at: now });
    } else if (near && !e.in && !last.in && end === last.from)
      Object.assign(last, { from: f, out: e.out + last.out, at: now });
    else {
      page.undo.push({ ...e, kind, at: now });
      if (page.undo.length > DEPTH) page.undo.shift();
    }
  }
  /** follow なら、焦点がよそにあっても、戻した所を見せる */
  undo(path = this.path, follow = false): boolean {
    return this.step(path, 'undo', 'redo', follow);
  }
  redo(path = this.path, follow = false): boolean {
    return this.step(path, 'redo', 'undo', follow);
  }
  private step(path: string, a: 'undo' | 'redo', b: 'undo' | 'redo', follow: boolean): boolean {
    const page = this.getPage(path);
    const e = page[a].pop();
    if (!e) return false;
    const [put, cut] = a === 'undo' ? [e.out, e.in] : [e.in, e.out];
    const here = path === this.path && (follow || document.activeElement === this.area);
    this.travel = true;
    if (here) this.replace(e.from, e.from + cut.length, put);
    else this.write(path, e.from, e.from + cut.length, put);
    this.travel = false;
    page.cut = true;
    page[b].push(e);
    if (here) this.reveal(e.from + put.length);
    return true;
  }

  /** old から s への書き換えを記録し、誤りの印をずらす */
  private note(old: string, s: string, kind: Origin): Edit[] {
    const { from, to, put } = findDifference(old, s);
    const out = old.slice(from, to);
    // まとめた置き換えでは、間の変わっていない行を、消えたことにしない
    const edits =
      kind === 'put' && out.includes('\n') && put.includes('\n')
        ? listChanges(out, put).map(e => ({ ...e, from: e.from + from }))
        : [{ from, del: to - from, ins: put.length }];
    for (const k of ISSUES) this.issues[k] = this.issues[k].flatMap(r => toList(follow(r, edits)));
    this.log(this.page, { from, out, in: put }, kind);
    return edits;
  }
  /** 入力欄の文字に画面を合わせる。変わった所があれば記録して知らせる */
  sync(kind: Origin = 'put'): void {
    const s = this.area.value;
    const old = this.last;
    const edited = s === old ? null : this.note(old, s, kind);
    this.last = s;
    this.node.data = s + '\n';
    this.page.text = s;
    if (edited) this.tell(edited, this.path);
    if (!this.canPaint) return;
    /** 注釈の中の文字は 1 */
    const quiet = new Uint8Array(s.length);
    for (const m of s.matchAll(TOKENS[0][1])) quiet.fill(1, m.index, m.index + m[0].length);
    for (const [k, re] of TOKENS) {
      const h = this.marks[k];
      h.clear();
      for (const m of s.matchAll(re))
        if (k === 'comment' || !quiet[m.index]) h.add(this.makeRange(m.index, m.index + m[0].length));
    }
    for (const k of ISSUES) this.mark(k, this.issues[k]);
  }

  private makeRange(from: number, to: number): StaticRange {
    const n = this.node.data.length;
    const r = new StaticRange({
      startContainer: this.node,
      startOffset: Math.min(from, n),
      endContainer: this.node,
      endOffset: Math.min(Math.max(from, to), n),
    });
    return r;
  }

  /** ranges: [[from, to], ...] */
  mark(kind: Ink, ranges: Span[]): void {
    if (kind === 'error' || kind === 'warn') this.issues[kind] = ranges;
    if (kind === 'spot') this.spotted = ranges.length > 0;
    if (!this.canPaint) return;
    const h = this.marks[kind];
    h.clear();
    for (const [f, t] of ranges) if (t > f) h.add(this.makeRange(f, t));
  }

  /** 開いているファイルを書き換える。sel が null なら、カーソルは元の文字の所に残る */
  replace(
    from: number,
    to: number,
    s: string,
    sel: Span | null = [from + s.length, from + s.length],
    kind: Origin = 'put',
  ): void {
    const { area } = this;
    const { box } = this;
    const top = box.scrollTop;
    const { selectionStart: a, selectionEnd: b } = area;
    const keep = (x: number) => (x <= from ? x : x >= to ? x + s.length - (to - from) : from);
    // 一部だけが書き換わる所に重なった選択は、残すと知らない所まで広がる
    const kept: Span = b <= from || a >= to || (a <= from && b >= to) ? [keep(a), keep(b)] : [keep(b), keep(b)];
    area.setRangeText(s, from, to, 'preserve');
    this.sync(kind);
    area.setSelectionRange(...(sel ?? kept));
    box.scrollTop = top;
  }

  goto(from: number, to = from): void {
    this.area.focus();
    this.select(from, to);
  }

  /** 焦点を移さずに選び、見える所まで送る */
  select(from: number, to: number): void {
    this.area.setSelectionRange(from, to);
    this.reveal(from);
  }

  /** pos にある行の、上と下の端。送りの枠の中身の上端から測る。折り返していれば、pos のある段 */
  private getRowAt(pos: number): Span {
    const r = this.getCharRect(Math.min(pos, this.node.data.length - 1));
    const mid = (r.top + r.bottom) / 2 - this.paint.getBoundingClientRect().top;
    const half = parseFloat(getComputedStyle(this.paint).lineHeight) / 2;
    return [mid - half, mid + half];
  }
  /** pos のある行の、下の端 */
  getFoot(pos: number): number {
    const end = this.node.data.indexOf('\n', pos);
    return this.getRowAt(Math.max(0, end - 1))[1];
  }
  /** 枠の中の、知らせや下書きの重ならない高さ */
  private get room(): number {
    return this.box.clientHeight - (parseFloat(getComputedStyle(this.box).scrollPaddingBottom) || 0);
  }
  /** top から始まる 1 行が、枠の中に見えているか。spare は、いま重なっているが空けられる高さ */
  shows(top: number, spare: number): boolean {
    const { box } = this;
    const row = parseFloat(getComputedStyle(this.paint).lineHeight);
    return top >= box.scrollTop - 1 && top + row <= box.scrollTop + this.room + spare + 1;
  }
  /** 書いている行か、検索で見ている行の、上と下の端。どちらでもなければ null */
  get caretRow(): Span | null {
    return document.activeElement === this.area || this.spotted ? this.getRowAt(this.area.selectionEnd) : null;
  }
  /** top から foot までが下にはみ出していれば送る。入りきらなければ、top の側を見せる */
  stretch([top, foot]: Span): void {
    const { box } = this;
    if (foot > box.scrollTop + this.room) box.scrollTop = Math.min(top, foot - this.room);
  }
  /** 書いている行が、下端に重なったものに隠れていれば送る */
  clear(): void {
    const row = this.caretRow;
    if (row && row[0] < this.box.scrollTop + this.box.clientHeight) this.stretch(row);
  }
  /** from から to までと、その下の 3 行が見えていなければ、from の前の 1 行から見えるように送る。入りきらなければ、終わりの側を見せる */
  look(from: number, to: number): void {
    const { box } = this;
    const [top, next] = this.getRowAt(from);
    const row = next - top;
    const { room } = this;
    const end = this.getFoot(to) + row * 3;
    if (top < box.scrollTop || end > box.scrollTop + room) box.scrollTop = Math.max(top - row, end - room);
  }

  /** pos の行が見える所まで送る */
  private reveal(pos: number): void {
    const r = document.createRange();
    const from = Math.min(pos, this.node.data.length - 1);
    r.setStart(this.node, from);
    r.setEnd(this.node, Math.min(from + 1, this.node.data.length));
    const { box } = this;
    const b = box.getBoundingClientRect();
    const y = r.getBoundingClientRect().top;
    const foot = box.clientHeight - this.room;
    if (y < b.top + 20 || y > b.bottom - foot - 60) box.scrollTop += y - b.top - (b.height - foot) / 3;
  }

  private findNumberAt(pos: number): Figure | null {
    for (const m of this.text.matchAll(NUMBER))
      if (m.index <= pos && pos <= m.index + m[0].length) return { from: m.index, text: m[0] };
    return null;
  }

  /** 数字を、書かれている桁の単位で steps だけ動かす */
  private nudge(n: Figure, base: string, steps: number): Figure {
    const digits = (base.split('.')[1] ?? '').length;
    const s = (Number(base) + steps * 10 ** -digits).toFixed(digits).replace(/^-(0(?:\.0+)?)$/, '$1');
    if (s === n.text) return n;
    this.replace(n.from, n.from + n.text.length, s, [n.from, n.from + s.length], 'scrub');
    this.hooks.onScrub();
    return { from: n.from, text: s };
  }

  private handleKey(e: KeyboardEvent): void {
    const { area } = this;
    if (e.isComposing) return;
    if (this.hooks.onKey(e)) {
      e.preventDefault();
      this.leave = false;
      return;
    }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const n = this.findNumberAt(area.selectionStart);
      if (n) {
        e.preventDefault();
        this.nudge(n, n.text, (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
      }
    } else if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !this.leave) {
      e.preventDefault();
      const p = area.selectionStart;
      this.replace(p, area.selectionEnd, '  ', undefined, 'type');
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && ['z', 'y'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) this.undo();
      else this.redo();
    } else if ((e.ctrlKey || e.metaKey) && e.key === '/') {
      e.preventDefault();
      this.toggleComment();
    }
    this.leave = e.key === 'Escape'; // Esc の後の Tab は欄の外へ移動する
  }

  private toggleComment(): void {
    const { selectionStart: a, selectionEnd: b } = this.area;
    const s = this.text;
    const from = s.lastIndexOf('\n', a - 1) + 1;
    const end = s.indexOf('\n', Math.max(a, b - (b > a ? 1 : 0)));
    const to = end < 0 ? s.length : end;
    const lines = s.slice(from, to).split('\n');
    const off = lines.every(l => !l.trim() || /^\s*#/.test(l));
    const out = lines.map(l => (!l.trim() ? l : off ? l.replace(/^(\s*)# ?/, '$1') : `# ${l}`)).join('\n');
    this.replace(from, to, out, [from, from + out.length]);
  }

  private bindScrub(): void {
    const { area } = this;
    addEventListener('keydown', e => e.key === 'Alt' && document.body.classList.add('scrub'));
    addEventListener('keyup', e => e.key === 'Alt' && document.body.classList.remove('scrub'));
    addEventListener('blur', () => document.body.classList.remove('scrub'));
    area.addEventListener('pointerdown', e => {
      if (!e.altKey || e.button) return;
      this.held = this.findNumberUnder(e.clientX, e.clientY);
      if (!this.held) return;
      const base = this.held.text;
      const x0 = e.clientX;
      area.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => {
        if (this.held) this.held = this.nudge(this.held, base, Math.round((m.clientX - x0) / 6));
      };
      const stop = () => {
        this.held = null;
        area.removeEventListener('pointermove', move);
        area.removeEventListener('pointerup', stop);
        area.removeEventListener('pointercancel', stop);
      };
      area.addEventListener('pointermove', move);
      area.addEventListener('pointerup', stop);
      area.addEventListener('pointercancel', stop);
    });
    // 標準の範囲選択や文字のドラッグ移動が割り込むと、本文が崩れる
    area.addEventListener('mousedown', e => this.held && e.preventDefault());
    area.addEventListener('dragstart', e => e.preventDefault());
  }

  /** 文字 1 つの場所。折り返しの継ぎ目では、空の矩形が混ざるので最後のものを使う */
  private getCharRect(i: number): DOMRect {
    const r = document.createRange();
    r.setStart(this.node, i);
    r.setEnd(this.node, i + 1);
    const q = r.getClientRects();
    return q[q.length - 1] ?? r.getBoundingClientRect();
  }

  /** from から to までの場所。折り返していれば、pos のある行だけ */
  getRect(from: number, to: number, pos = from): DOMRect | null {
    if (from >= this.node.data.length) return null;
    const r = document.createRange();
    const here = this.getCharRect(pos);
    r.setStart(this.node, from);
    r.setEnd(this.node, Math.min(to, this.node.data.length));
    return [...r.getClientRects()].find(q => q.width && here.top < q.bottom && here.bottom > q.top) ?? here;
  }

  /** 画面上の点にある文字の位置。文字がなければ null */
  getOffsetAt(x: number, y: number): number | null {
    const { data } = this.node;
    const half = parseFloat(getComputedStyle(this.paint).lineHeight) / 2;
    // 文字は上から下、左から右に並ぶので、二分探索できる
    const find = (lo: number, hi: number): number | null => {
      if (lo > hi) return null;
      const mid = (lo + hi) >> 1;
      const q = this.getCharRect(mid);
      const cy = (q.top + q.bottom) / 2;
      if (y > cy + half) return find(mid + 1, hi);
      if (y < cy - half || data[mid] === '\n' || x < q.left) return find(lo, mid - 1);
      return x >= q.right ? find(mid + 1, hi) : mid;
    };
    return find(0, this.text.length - 1);
  }

  /** 画面上の点にある数字。文字の位置は下に敷いた #paint で測る */
  private findNumberUnder(x: number, y: number): Figure | null {
    const r = document.createRange();
    for (const m of this.text.matchAll(NUMBER)) {
      r.setStart(this.node, m.index);
      r.setEnd(this.node, m.index + m[0].length);
      for (const q of r.getClientRects())
        if (x >= q.left - 3 && x <= q.right + 3 && y >= q.top - 4 && y <= q.bottom + 4)
          return { from: m.index, text: m[0] };
    }
    return null;
  }
}

/** 評価した後に入力された分だけ位置をずらす。消えた文字なら null */
export const follow = (span: Span, edits: Edit[]): Span | null =>
  edits.reduce<Span | null>((at, { from, del, ins }) => {
    if (!at || at[1] <= from) return at;
    return at[0] >= from + del ? [at[0] + ins - del, at[1] + ins - del] : null;
  }, span);

/** 文字 a から b への違いを、follow が読める書き換えの並びにする。行ごとに比べる */
export function listChanges(a: string, b: string): Edit[] {
  if (a === b) return [];
  const p = a.split(/(?<=\n)/);
  const q = b.split(/(?<=\n)/);
  const n = p.length;
  const m = q.length;
  const same = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      same[i][j] = p[i] === q[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  const out: Edit[] = [];
  /** b の各行の始まり */
  const at = [0];
  for (const line of q) at.push(at[at.length - 1] + line.length);
  /** b の j 行目での書き換え。直前の書き換えとつながっていれば、それを広げる */
  const openEdit = (j: number): Edit => {
    const last = out.at(-1);
    if (last && last.from + last.ins === at[j]) return last;
    const e = { from: at[j], del: 0, ins: 0 };
    out.push(e);
    return e;
  };
  const path: [i: number, j: number][] = [[0, 0]];
  for (const [i, j] of path) {
    if (i >= n && j >= m) break;
    if (i < n && j < m && p[i] === q[j]) path.push([i + 1, j + 1]);
    else if (j >= m || (i < n && same[i + 1][j] >= same[i][j + 1])) {
      openEdit(j).del += p[i].length;
      path.push([i + 1, j]);
    } else {
      openEdit(j).ins += q[j].length;
      path.push([i, j + 1]);
    }
  }
  return out;
}
