// 透明な textarea の下に、同じ字組の文字を敷いて色を付ける。
// 入力と日本語変換はブラウザ本来のものがそのまま働く。
// 開けるのは一度に 1 ファイル。文字・取り消しの記録・カーソルは、ファイル(page)ごとに持つ。
// ブラウザの取り消しはページ全体で一つなので、別のファイルの変更まで戻ってしまう。だから使わない。

const TOKENS = [
  ['comment', /(?:^|(?<=\s))#[^\n]*/gu],
  [
    'key',
    /^(?:tempo|meter|scale|echo|room|master|synth|fn|fx|import|scene|song)\b|(?<=^import\b[^\n#]*\s)from(?=\s)|(?<![\p{L}\p{N}_])(?:self|in)(?![\p{L}\p{N}_])/gmu,
  ],
  ['head', /^[-!]?[\p{L}_][\p{L}\p{N}_]*(?=[ \t]*:)/gmu],
  ['verb', /(?<=\|\s*)[\p{L}_][\p{L}\p{N}_]*|(?<=\s\()[\p{L}_][\p{L}\p{N}_]*(?=\)|\s+(?:[^\s<>*/+\-]|-\d))/gu],
  ['pipe', /\|/gu],
  ['number', /(?<![\p{L}\p{N}_#])-?\d+(?:\.\d+)?/gu],
];
const NUMBER = /(?<![\p{L}\p{N}_#.])-?\d+(?:\.\d+)?|(?<![\p{L}\p{N}_#.])-?\.\d+/gu;

const PAUSE = 700; // これより間が空いたら、取り消しの区切りにする(ミリ秒)
const DEPTH = 500;
const blank = text => ({ text, undo: [], redo: [], sel: [0, 0], top: 0 });

export class Editor {
  /** @param {{ onEdit?: (e: {from:number, del:number, ins:number}, path: string) => void, onScrub?: () => void, onKey?: (e: KeyboardEvent) => boolean }} hooks */
  constructor(area, paint, hooks) {
    Object.assign(this, { area, paint, hooks });
    this.node = paint.appendChild(document.createTextNode(''));
    this.canPaint = 'highlights' in CSS && typeof Highlight === 'function';
    document.documentElement.classList.toggle('nohl', !this.canPaint);
    this.marks = {};
    if (this.canPaint)
      for (const k of ['comment', 'number', 'pipe', 'verb', 'head', 'key', 'warn', 'error', 'active']) {
        this.marks[k] = new Highlight();
        CSS.highlights.set(k, this.marks[k]);
      }
    if (this.canPaint) {
      this.marks.comment.priority = 5;
      this.marks.error.priority = 8;
      ['active'].forEach((k, i) => {
        this.marks[k].priority = 9 + i;
      });
    }
    this.issues = { error: [], warn: [] };
    this.pages = new Map([['main', blank('')]]);
    this.path = 'main';
    this.last = '';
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
      if (/^history/.test(e.inputType)) {
        e.preventDefault();
        this[e.inputType === 'historyUndo' ? 'undo' : 'redo']();
      }
    });
    area.addEventListener('keydown', e => this.key(e));
    this.bindScrub();
  }

  /** 開いているファイルの文字 */
  get text() {
    return this.area.value;
  }
  get page() {
    return this.pages.get(this.path);
  }
  read(path) {
    return path === this.path ? this.area.value : this.pages.get(path)?.text;
  }
  /** main のほかのファイル。中身が変わるまで、同じ Map を返す */
  get files() {
    return (this.snap ??= new Map(
      [...this.pages.keys()]
        .filter(p => p !== 'main')
        .sort()
        .map(p => [p, this.read(p)]),
    ));
  }

  add(path, text) {
    this.pages.set(path, blank(text));
    if (path === this.path) this.show();
    if (path !== 'main') this.snap = null;
  }
  drop(path) {
    const page = this.pages.get(path);
    if (path === this.path) this.open('main');
    page.text = this.read(path);
    this.pages.delete(path);
    this.snap = null;
    return page;
  }
  rename(from, to) {
    const page = this.pages.get(from);
    this.pages.delete(from);
    this.pages.set(to, page);
    if (this.path === from) this.path = to;
    this.snap = null;
  }

  open(path) {
    if (path === this.path || !this.pages.has(path)) return;
    const was = this.page;
    const box = this.area.closest('#editor');
    if (was)
      Object.assign(was, {
        text: this.area.value,
        sel: [this.area.selectionStart, this.area.selectionEnd],
        top: box.scrollTop,
        cut: true,
      });
    this.path = path;
    this.show();
    this.area.setSelectionRange(...this.page.sel);
    box.scrollTop = this.page.top;
  }
  show() {
    this.last = this.area.value = this.page.text;
    this.issues = { error: [], warn: [] };
    this.mark('active', []);
    this.sync();
  }

  /** 開いていないファイルも書き換えられる。sel を渡さなければ、カーソルは元の文字の所に残る */
  write(path, from, to, s) {
    if (path === this.path) return this.replace(from, to, s, null);
    const page = this.pages.get(path);
    const out = page.text.slice(from, to);
    page.text = page.text.slice(0, from) + s + page.text.slice(to);
    page.sel = page.sel.map(x => (x <= from ? x : x >= to ? x + s.length - (to - from) : from));
    this.log(page, { from, out, in: s }, 'put');
    this.tell({ from, del: to - from, ins: s.length }, path);
  }
  tell(e, path) {
    if (path !== 'main') this.snap = null;
    this.hooks.onEdit?.(e, path);
  }

  /** 取り消しの記録。続けて打った文字や、つまんで動かした数字は、一つにまとめる */
  log(page, e, kind) {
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
  undo(path = this.path) {
    return this.step(path, 'undo', 'redo');
  }
  redo(path = this.path) {
    return this.step(path, 'redo', 'undo');
  }
  step(path, a, b) {
    const page = this.pages.get(path);
    const e = page[a].pop();
    if (!e) return false;
    const [put, cut] = a === 'undo' ? [e.out, e.in] : [e.in, e.out];
    const here = path === this.path && document.activeElement === this.area;
    this.travel = true;
    if (here) this.replace(e.from, e.from + cut.length, put);
    else this.write(path, e.from, e.from + cut.length, put);
    this.travel = false;
    page.cut = true;
    page[b].push(e);
    if (here) this.reveal(e.from + put.length);
    return true;
  }

  /** 入力欄の文字に画面を合わせる。変わった所があれば記録して知らせる */
  sync(kind = 'put') {
    const s = this.area.value;
    const old = this.last;
    let edited = null;
    if (s !== old) {
      let a = 0;
      let z = 0;
      const n = Math.min(s.length, old.length);
      while (a < n && s[a] === old[a]) a++;
      while (z < n - a && s[s.length - 1 - z] === old[old.length - 1 - z]) z++;
      edited = { from: a, del: old.length - a - z, ins: s.length - a - z };
      for (const k of Object.keys(this.issues))
        this.issues[k] = this.issues[k].map(r => follow(r, [edited])).filter(Boolean);
      this.log(this.page, { from: a, out: old.slice(a, old.length - z), in: s.slice(a, s.length - z) }, kind);
    }
    this.last = s;
    this.node.data = s + '\n';
    this.page.text = s;
    if (edited) this.tell(edited, this.path);
    if (!this.canPaint) return;
    const quiet = [...s.matchAll(TOKENS[0][1])].map(m => [m.index, m.index + m[0].length]);
    for (const [k, re] of TOKENS) {
      const h = this.marks[k];
      h.clear();
      for (const m of s.matchAll(re))
        if (k === 'comment' || !quiet.some(([f, t]) => m.index >= f && m.index < t))
          h.add(this.range(m.index, m.index + m[0].length));
    }
    for (const [k, ranges] of Object.entries(this.issues)) this.mark(k, ranges);
  }

  range(from, to) {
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
  mark(kind, ranges) {
    if (this.issues[kind]) this.issues[kind] = ranges;
    if (!this.canPaint) return;
    const h = this.marks[kind];
    h.clear();
    for (const [f, t] of ranges) if (t > f) h.add(this.range(f, t));
  }

  /** 開いているファイルを書き換える。sel が null なら、カーソルは元の文字の所に残る */
  replace(from, to, s, sel = [from + s.length, from + s.length], kind = 'put') {
    const { area } = this;
    const box = area.closest('#editor');
    const top = box.scrollTop;
    area.setRangeText(s, from, to, 'preserve');
    this.sync(kind);
    if (sel) area.setSelectionRange(...sel);
    box.scrollTop = top;
  }

  goto(from, to = from) {
    this.area.focus();
    this.area.setSelectionRange(from, to);
    this.reveal(from);
  }

  /** from の行が見える所まで送る */
  reveal(from) {
    const r = document.createRange();
    from = Math.min(from, this.node.data.length - 1);
    r.setStart(this.node, from);
    r.setEnd(this.node, Math.min(from + 1, this.node.data.length));
    const box = this.area.closest('#editor');
    const b = box.getBoundingClientRect();
    const y = r.getBoundingClientRect().top;
    if (y < b.top + 20 || y > b.bottom - 60) box.scrollTop += y - b.top - b.height / 3;
  }

  numberAt(pos) {
    for (const m of this.text.matchAll(NUMBER))
      if (m.index <= pos && pos <= m.index + m[0].length) return { from: m.index, text: m[0] };
    return null;
  }

  /** 数字を、書かれている桁の単位で steps だけ動かす */
  nudge(n, base, steps) {
    const digits = (base.split('.')[1] ?? '').length;
    const s = (Number(base) + steps * 10 ** -digits).toFixed(digits).replace(/^-(0(?:\.0+)?)$/, '$1');
    if (s === n.text) return n;
    this.replace(n.from, n.from + n.text.length, s, [n.from, n.from + s.length], 'scrub');
    this.hooks.onScrub?.();
    return { from: n.from, text: s };
  }

  key(e) {
    const { area } = this;
    if (e.isComposing) return;
    if (this.hooks.onKey?.(e)) {
      e.preventDefault();
      this.leave = false;
      return;
    }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const n = this.numberAt(area.selectionStart);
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

  toggleComment() {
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

  bindScrub() {
    const { area } = this;
    addEventListener('keydown', e => e.key === 'Alt' && document.body.classList.add('scrub'));
    addEventListener('keyup', e => e.key === 'Alt' && document.body.classList.remove('scrub'));
    addEventListener('blur', () => document.body.classList.remove('scrub'));
    let active = false;
    area.addEventListener('pointerdown', e => {
      if (!e.altKey || e.button) return;
      let n = this.numberUnder(e.clientX, e.clientY);
      if (!n) return;
      active = true;
      const base = n.text;
      const x0 = e.clientX;
      area.setPointerCapture(e.pointerId);
      const move = m => {
        n = this.nudge(n, base, Math.round((m.clientX - x0) / 6));
      };
      const stop = () => {
        active = false;
        area.removeEventListener('pointermove', move);
        area.removeEventListener('pointerup', stop);
        area.removeEventListener('pointercancel', stop);
      };
      area.addEventListener('pointermove', move);
      area.addEventListener('pointerup', stop);
      area.addEventListener('pointercancel', stop);
    });
    // 標準の範囲選択や文字のドラッグ移動が割り込むと、本文が崩れる
    area.addEventListener('mousedown', e => active && e.preventDefault());
    area.addEventListener('dragstart', e => e.preventDefault());
  }

  /** 文字 1 つの場所。折り返しの継ぎ目では、空の矩形が混ざるので最後のものを使う */
  charRect(i) {
    const r = document.createRange();
    r.setStart(this.node, i);
    r.setEnd(this.node, i + 1);
    const q = r.getClientRects();
    return q[q.length - 1] ?? r.getBoundingClientRect();
  }

  /** from から to までの場所。折り返していれば、pos のある行だけ */
  rectOf(from, to, pos = from) {
    if (from >= this.node.data.length) return null;
    const r = document.createRange();
    const here = this.charRect(pos);
    r.setStart(this.node, from);
    r.setEnd(this.node, Math.min(to, this.node.data.length));
    return [...r.getClientRects()].find(q => q.width && here.top < q.bottom && here.bottom > q.top) ?? here;
  }

  /** 画面上の点にある文字の位置。文字がなければ null */
  offsetAt(x, y) {
    let lo = 0;
    let hi = this.text.length - 1;
    const half = parseFloat(getComputedStyle(this.paint).lineHeight) / 2;
    while (lo <= hi) {
      // 文字は上から下、左から右に並ぶので、二分探索できる
      const mid = (lo + hi) >> 1;
      const q = this.charRect(mid);
      const cy = (q.top + q.bottom) / 2;
      if (y > cy + half) lo = mid + 1;
      else if (y < cy - half) hi = mid - 1;
      else if (this.node.data[mid] === '\n' || x < q.left) hi = mid - 1;
      else if (x >= q.right) lo = mid + 1;
      else return mid;
    }
    return null;
  }

  /** 画面上の点にある数字。文字の位置は下に敷いた #paint で測る */
  numberUnder(x, y) {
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
export function follow([from, to], edits) {
  for (const { from: f, del, ins } of edits) {
    if (to <= f) continue;
    if (from >= f + del) {
      from += ins - del;
      to += ins - del;
    } else return null;
  }
  return [from, to];
}

/** 文字 a から b への違いを、follow が読める書き換えの並びにする。行ごとに比べる */
export function changes(a, b) {
  if (a === b) return [];
  const p = a.split(/(?<=\n)/);
  const q = b.split(/(?<=\n)/);
  const n = p.length;
  const m = q.length;
  const same = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      same[i][j] = p[i] === q[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  let at = 0;
  while (i < n || j < m) {
    if (i < n && j < m && p[i] === q[j]) {
      at += q[j].length;
      i++;
      j++;
      continue;
    }
    const e = { from: at, del: 0, ins: 0 };
    while ((i < n || j < m) && !(i < n && j < m && p[i] === q[j]))
      if (j >= m || (i < n && same[i + 1][j] >= same[i][j + 1])) e.del += p[i++].length;
      else e.ins += q[j++].length;
    at += e.ins;
    out.push(e);
  }
  return out;
}
