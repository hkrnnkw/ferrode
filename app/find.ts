// コードの中の検索と置換。探すのは、開いているファイルだけ。コードの上に出る帯を受け持ち、文字の計算は seek.ts がする。
// いま見ている一致は、入力欄の選択そのもの。だから閉じた後も、そこから書き続けられる。

import { findClosest, el } from './dom.ts';
import type { Editor, Span } from './editor.ts';
import { type Icon, ICONS } from './icons.ts';
import { type Found, type Query, fill, fillAll, findLanding, quote, seek, getWordAt } from './seek.ts';

type Option = 'exact' | 'word' | 'regex';
const OPTIONS: [name: Option, label: string, title: string, code: string][] = [
  ['exact', 'Aa', 'Match case (Alt+C)', 'KeyC'],
  ['word', 'ab', 'Whole word (Alt+W)', 'KeyW'],
  ['regex', '.*', 'Regular expression (Alt+R)', 'KeyR'],
];
const makeButton = (cls: string, title: string, face: { icon: Icon } | string, act: () => void) => {
  const b = el('button', cls);
  b.type = 'button';
  b.title = title;
  b.setAttribute('aria-label', title);
  if (typeof face === 'string') b.textContent = face;
  else b.innerHTML = ICONS[face.icon];
  b.onclick = act;
  return b;
};
const makeField = (name: string) => {
  const i = el('input');
  Object.assign(i, { type: 'text', placeholder: name, spellcheck: false, autocapitalize: 'off', autocomplete: 'off' });
  i.setAttribute('aria-label', name);
  return i;
};

const LIMIT = 500; // 正規表現を、これより長くは探さない(ミリ秒)
/** 見つかった所。null は読めない正規表現、'slow' は打ち切ったとき */
type Answer = Found[] | null | 'slow';
interface Job {
  src: string;
  query: Query;
  onDone: (a: Answer) => void;
}
/** 正規表現を Worker で探す。続けて頼まれたら、最後のものにだけ答える */
class Seeker {
  private worker: Worker | null = null;
  private ready = false;
  /** Worker を作れない所では、画面の側で探す */
  private broken = false;
  private running: Job | null = null;
  private next: Job | null = null;
  private timer = 0;

  ask(job: Job): void {
    this.next = job;
    this.run();
  }
  cancel(): void {
    this.next = null;
    this.running = this.running && { ...this.running, onDone: () => {} };
  }
  private run(): void {
    const job = this.next;
    if (!job || this.running) return;
    if (this.broken) {
      this.next = null;
      job.onDone(seek(job.src, job.query));
      return;
    }
    this.worker ??= this.start();
    if (!this.ready) return;
    this.next = null;
    this.running = job;
    this.worker.postMessage({ src: job.src, query: job.query });
    this.timer = window.setTimeout(() => {
      this.stop();
      this.end('slow');
    }, LIMIT);
  }
  private start(): Worker {
    const w = new Worker(new URL('./seeker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<Found[] | null | 'ready'>) => {
      if (data === 'ready') {
        this.ready = true;
        this.run();
      } else this.end(data);
    };
    w.onerror = () => {
      this.broken = true;
      this.stop();
      this.run();
    };
    return w;
  }
  private stop(): void {
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
  }
  private end(a: Answer): void {
    clearTimeout(this.timer);
    const job = this.running;
    this.running = null;
    if (!this.next) job?.onDone(a);
    this.run();
  }
}

/** ⌘ のある端末では、Ctrl+F や Ctrl+H は文字を動かす・消すキーなので奪わない */
const MAC = !!globalThis.navigator?.platform.startsWith('Mac');

interface Hooks {
  /** 帯を出す前に、上に重なっているものをどける */
  reach: () => void;
  /** 選んでいる所が動いた */
  onMove: () => void;
  say: (text: string) => void;
}

export class Find {
  private readonly box: HTMLElement;
  private readonly editor: Editor;
  private readonly hooks: Hooks;
  private readonly what = makeField('Find');
  private readonly into = makeField('Replace');
  private readonly count = el('output');
  private readonly fold: HTMLButtonElement;
  private readonly swapRow: HTMLElement;
  private readonly options: Record<Option, boolean> = { exact: false, word: false, regex: false };
  private found: Found[] = [];
  /** 帯から置き換えて、まだ取り消していない回数 */
  private done = 0;
  /** 帯から取り消して、まだやり直していない回数 */
  private undone = 0;
  private readonly seeker = new Seeker();
  /** 探し終わるのを待っていること。待っていなければ null */
  private waits: (() => void)[] | null = null;
  /** 探せなかったわけ */
  private trouble = '';
  /** 帯を開く前に選んでいた所。一致へ動いたら null */
  private was: Span | null = null;

  constructor(box: HTMLElement, editor: Editor, hooks: Hooks) {
    this.box = box;
    this.editor = editor;
    this.hooks = hooks;
    this.fold = makeButton('fold', 'Show or hide replace (Ctrl+H, ⌥⌘F on Mac)', { icon: 'twist' }, () => {
      this.unfold(!!this.swapRow.hidden);
      (this.swapRow.hidden ? this.what : this.into).focus();
    });
    const toggles = OPTIONS.map(([name, label, title]) => {
      const b = makeButton('option', title, label, () => this.flip(name));
      b.dataset.option = name;
      b.setAttribute('aria-pressed', 'false');
      return b;
    });
    this.swapRow = el(
      'div',
      'row',
      this.into,
      makeButton('word', 'Replace this match (Enter)', 'Replace', () => this.swap()),
      makeButton('word', 'Replace every match (Ctrl+Alt+Enter)', 'All', () => this.swapAll()),
    );
    box.append(
      this.fold,
      el(
        'div',
        'rows',
        el(
          'div',
          'row',
          this.what,
          this.count,
          ...toggles,
          makeButton('prev', 'Previous match (Shift+Enter)', { icon: 'up' }, () => this.step(true)),
          makeButton('next', 'Next match (Enter)', { icon: 'down' }, () => this.step()),
        ),
        this.swapRow,
      ),
      makeButton('shut', 'Close (Esc)', { icon: 'close' }, () => this.close()),
    );
    this.unfold(false);
    this.what.addEventListener('input', () => {
      this.forget();
      this.search();
      this.selectNearest();
    });
    this.into.addEventListener('input', () => this.forget());
    editor.area.addEventListener('input', () => this.forget());
    editor.area.addEventListener('focus', () => {
      this.was = null;
    });
    box.addEventListener('keydown', e => this.handleKey(e));
    // ほかの欄がキーを止めていても、ブラウザの検索は開かせない
    addEventListener('keydown', e => this.summon(e), true);
    document.addEventListener('selectionchange', () => this.show());
  }

  private get shown(): boolean {
    return !this.box.hidden;
  }
  /** 入力欄で選んでいる一致 */
  private get at(): Found | undefined {
    const { selectionStart, selectionEnd } = this.editor.area;
    return this.found.find(m => m.from === selectionStart && m.to === selectionEnd);
  }

  /* ---------- 出し入れ ---------- */

  /** どこにいても効くキー */
  private summon(e: KeyboardEvent): void {
    const held = e.metaKey || (e.ctrlKey && !MAC);
    const letter = held && !e.altKey ? e.key.toLowerCase() : '';
    const find = letter === 'f' && !e.shiftKey;
    const swap = (letter === 'h' && !e.shiftKey) || (e.metaKey && e.altKey && e.code === 'KeyF');
    const go = letter === 'g' || (e.key === 'F3' && !e.ctrlKey && !e.metaKey && !e.altKey);
    if (!find && !swap && !go) return;
    e.preventDefault();
    if (e.isComposing) return; // 変換の途中でも、ブラウザの検索は開かせない
    if (find || swap || !this.what.value) this.open(swap);
    else {
      this.reveal();
      this.step(e.shiftKey);
    }
  }
  private reveal(): void {
    this.hooks.reach();
    if (this.shown) return;
    this.box.hidden = false;
    this.forget();
    this.search();
  }
  /** 帯を出して、打てるようにする。コードの中から開いたら、選んでいる文字か、カーソルのある言葉を探す */
  open(swap = false): void {
    const { area, text } = this.editor;
    const { selectionStart: from, selectionEnd: end } = area;
    const inside = document.activeElement === area;
    const picked = text.slice(from, end);
    const seed = !inside || picked.includes('\n') ? '' : picked || getWordAt(text, from);
    const again = this.box.contains(document.activeElement);
    this.reveal();
    if (seed) {
      this.what.value = this.options.regex ? quote(seed) : seed;
      this.search();
      // 同じ文字が並んでいても、選んでいたものから動かない
      this.runWhenReady(() => {
        const { found } = this;
        this.select(
          found.find(m => m.from === from && m.to === end) ?? found.find(m => (picked ? m.to > from : m.to >= from)),
        );
        if (inside) this.was = [from, end];
      });
    }
    if (swap) this.unfold(true);
    const to = swap && again ? this.into : this.what;
    to.focus();
    to.select();
  }
  private unfold(on: boolean): void {
    this.swapRow.hidden = !on;
    this.fold.setAttribute('aria-expanded', String(on));
  }
  private close(): void {
    this.box.hidden = true;
    this.search();
    // 開いて閉じただけなら、書いていた所へ戻る
    if (this.was && document.activeElement !== this.editor.area) this.editor.area.setSelectionRange(...this.was);
    this.was = null;
    this.editor.area.focus({ preventScroll: true });
    this.hooks.onMove();
  }
  /** コードの欄で押した Esc でも閉じる。使ったら true */
  escape(e: KeyboardEvent): boolean {
    if (e.key !== 'Escape' || !this.shown) return false;
    this.close();
    return true;
  }

  /* ---------- 探す ---------- */

  /** コードが変わった */
  refresh(): void {
    this.was = null;
    this.search();
  }
  /** 別のファイルを開いた */
  turn(): void {
    this.forget();
    this.refresh();
  }
  /** ここからの Ctrl+Z は、帯の置き換えを指さない */
  private forget(): void {
    this.done = 0;
    this.undone = 0;
  }
  private search(): void {
    const query = { text: this.what.value, ...this.options };
    const src = this.editor.text;
    if (this.shown && query.regex && query.text) {
      this.waits ??= [];
      this.found = []; // 前の場所は、もう当てにできない
      this.seeker.ask({ src, query, onDone: a => this.take(a) });
    } else {
      this.seeker.cancel();
      this.take(this.shown ? seek(src, query) : []);
    }
  }
  private take(a: Answer): void {
    this.trouble = a === null ? 'Invalid' : a === 'slow' ? 'Too slow' : '';
    this.found = Array.isArray(a) ? a : [];
    this.what.classList.toggle('no', !!this.trouble);
    this.what.setAttribute('aria-invalid', String(!!this.trouble));
    const waits = this.waits ?? [];
    this.waits = null;
    this.show();
    for (const act of waits) this.runWhenReady(act);
  }
  /** 探し終わってから行う */
  private runWhenReady(act: () => void): void {
    if (this.waits) this.waits.push(act);
    else act();
  }
  private show(): void {
    if (this.waits) return;
    const { at, found, editor } = this;
    editor.mark(
      'found',
      found.filter(m => m !== at).map(m => [m.from, m.to]),
    );
    editor.mark('spot', at ? [[at.from, at.to]] : []);
    const text = !this.what.value
      ? ''
      : this.trouble
        ? this.trouble
        : found.length
          ? `${at ? found.indexOf(at) + 1 : '?'} / ${found.length}`
          : 'None';
    if (this.count.value !== text) this.count.value = text;
  }
  private select(m: Found | undefined): void {
    if (!m) return;
    this.was = null;
    this.editor.select(m.from, m.to);
    this.show();
    this.hooks.onMove();
  }
  /** いまの所か、その後の最初の一致へ */
  private selectNearest(): void {
    this.runWhenReady(() => {
      const { selectionStart } = this.editor.area;
      this.select(this.at ?? this.found.find(m => m.from >= selectionStart) ?? this.found[0]);
    });
  }
  /** 次か、前の一致へ。端まで来たら、反対の端へ回る */
  private step(back = false): void {
    this.runWhenReady(() => {
      const { found } = this;
      const { selectionStart, selectionEnd } = this.editor.area;
      this.select(
        back
          ? (found.findLast(m => m.to <= selectionStart) ?? found.at(-1))
          : (found.find(m => m.from >= selectionEnd) ?? found[0]),
      );
    });
  }
  private flip(name: Option): void {
    this.options[name] = !this.options[name];
    this.box.querySelector(`[data-option="${name}"]`)?.setAttribute('aria-pressed', String(this.options[name]));
    this.search();
    this.selectNearest();
    this.what.focus();
  }

  /* ---------- 置き換える ---------- */

  /** いまの一致を置き換えて、次へ進む。まだどれも選んでいなければ、選ぶだけ */
  private swap(): void {
    this.runWhenReady(() => {
      const { at } = this;
      if (at) this.write(at.from, at.to, fill(this.into.value, at, this.options.regex));
      this.step();
    });
  }
  /** すべて置き換える。取り消しは一度で済む */
  private swapAll(): void {
    this.runWhenReady(() => {
      const { found, editor, options } = this;
      const last = found.at(-1);
      if (!last) return;
      const { from } = found[0];
      const into = this.into.value;
      const all = fillAll(editor.text, found, into, options.regex);
      const caret = findLanding(editor.area.selectionEnd, found, into, options.regex);
      this.write(from, last.to, all.slice(from, all.length - (editor.text.length - last.to)), caret);
      this.hooks.say(`Replaced: ${found.length}`);
    });
  }
  private write(from: number, to: number, s: string, caret = from + s.length): void {
    if (this.editor.text.slice(from, to) !== s) {
      this.done++;
      this.undone = 0;
    }
    this.editor.replace(from, to, s, [caret, caret]);
  }
  /** 帯での置き換えを、取り消すか、やり直す */
  private travel(redo: boolean): void {
    const { editor } = this;
    if (!(redo ? editor.redo(editor.path, true) : editor.undo(editor.path, true))) return;
    const by = redo ? 1 : -1;
    this.done = Math.max(0, this.done + by);
    this.undone = Math.max(0, this.undone - by);
  }

  /* ---------- 帯の中のキー ---------- */

  private handleKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    const held = e.ctrlKey || e.metaKey;
    const input = findClosest(e, 'input');
    const letter = held && !e.altKey ? e.key.toLowerCase() : '';
    const redo = letter === 'y' || e.shiftKey;
    const option = e.altKey && !e.ctrlKey && OPTIONS.find(([, , , code]) => code === e.code);
    if (e.key === 'Escape') this.close();
    else if (option) this.flip(option[0]);
    else if (e.key === 'Enter' && held && e.altKey) this.swapAll();
    else if (e.key === 'Enter' && !held && !e.altKey && input) {
      if (input === this.into) this.swap();
      else this.step(e.shiftKey);
    } else if ((letter === 'z' || letter === 'y') && (!input || (redo ? this.undone : this.done))) {
      this.travel(redo); // 置き換えたばかりなら、欄に打った文字ではなく、コードを戻す
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
}
