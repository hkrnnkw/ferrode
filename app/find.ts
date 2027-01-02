// コードの中の検索と置換。探すのは、開いているファイルだけ。上半分は文字の計算、下半分はコードの上に出る帯。
// いま見ている一致は、入力欄の選択そのもの。だから閉じた後も、そこから書き続けられる。

import { closest, el } from './dom.ts';
import type { Editor } from './editor.ts';
import { type Icon, ICONS } from './icons.ts';

/** 探し方。exact は大文字と小文字を分ける、word は語の全体、regex は正規表現 */
export interface Query {
  text: string;
  exact?: boolean;
  word?: boolean;
  regex?: boolean;
}
/** 見つかった所 1 つ。groups は正規表現の ( ) の中身で、0 は全体 */
export interface Found {
  from: number;
  to: number;
  groups: (string | undefined)[];
}

const LETTER = '[\\p{L}\\p{N}_]';
const quote = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** src の中で q に合う所。正規表現として読めなければ null。長さのない一致は数えない */
export function seek(src: string, { text, exact, word, regex }: Query): Found[] | null {
  if (!text) return [];
  const body = regex ? text : quote(text);
  const flags = exact ? 'gmu' : 'gimu';
  try {
    const plain = new RegExp(body, flags);
    // 「| bd」のように記号で始まる・終わるものは、その側の隣に何があってもよい
    const re = word
      ? new RegExp(`(?:(?<!${LETTER})|(?!${LETTER}))(?:${body})(?:(?!${LETTER})|(?<!${LETTER}))`, flags)
      : plain;
    return [...src.matchAll(re)].flatMap(m =>
      m[0] ? [{ from: m.index, to: m.index + m[0].length, groups: [...m] }] : [],
    );
  } catch {
    return null;
  }
}

/** 一致した所に入れる文字。正規表現のときだけ、$1 や $& や \n を読み替える */
export const fill = (into: string, { groups }: Found, regex = false): string =>
  regex
    ? into.replace(/\$([$&\d])|\\([nt\\])/g, (all, mark?: string, slash?: string) => {
        if (slash) return { n: '\n', t: '\t' }[slash] ?? slash;
        if (mark === '$') return '$';
        const i = mark === '&' ? 0 : Number(mark);
        return i < groups.length ? (groups[i] ?? '') : all;
      })
    : into;

/** src の list をすべて置き換えた文字 */
export const fillAll = (src: string, list: Found[], into: string, regex = false): string =>
  list.map((m, i) => src.slice(list[i - 1]?.to ?? 0, m.from) + fill(into, m, regex)).join('') +
  src.slice(list.at(-1)?.to ?? 0);

/** pos にかかっている言葉 */
export const wordAt = (src: string, pos: number): string =>
  (/[\p{L}\p{N}_]*$/u.exec(src.slice(0, pos))?.[0] ?? '') + (/^[\p{L}\p{N}_]*/u.exec(src.slice(pos))?.[0] ?? '');

type Option = 'exact' | 'word' | 'regex';
const OPTIONS: [name: Option, label: string, title: string, code: string][] = [
  ['exact', 'Aa', 'Match case (Alt+C)', 'KeyC'],
  ['word', 'ab', 'Whole word (Alt+W)', 'KeyW'],
  ['regex', '.*', 'Regular expression (Alt+R)', 'KeyR'],
];
const button = (cls: string, title: string, face: { icon: Icon } | string, act: () => void) => {
  const b = el('button', cls);
  b.type = 'button';
  b.title = title;
  b.setAttribute('aria-label', title);
  if (typeof face === 'string') b.textContent = face;
  else b.innerHTML = ICONS[face.icon];
  b.onclick = act;
  return b;
};
const field = (name: string) => {
  const i = el('input');
  Object.assign(i, { type: 'text', placeholder: name, spellcheck: false, autocapitalize: 'off', autocomplete: 'off' });
  i.setAttribute('aria-label', name);
  return i;
};

interface Hooks {
  /** 帯を出す前に、上に重なっているものをどける */
  reach: () => void;
  /** 選んでいる所が動いた */
  moved: () => void;
  say: (text: string) => void;
}

export class Find {
  private readonly box: HTMLElement;
  private readonly editor: Editor;
  private readonly hooks: Hooks;
  private readonly what = field('Find');
  private readonly into = field('Replace');
  private readonly count = el('output');
  private readonly fold: HTMLButtonElement;
  private readonly swapRow: HTMLElement;
  private readonly options: Record<Option, boolean> = { exact: false, word: false, regex: false };
  private found: Found[] = [];
  /** 帯から置き換えて、まだ取り消していない回数 */
  private done = 0;

  constructor(box: HTMLElement, editor: Editor, hooks: Hooks) {
    this.box = box;
    this.editor = editor;
    this.hooks = hooks;
    this.fold = button('fold', 'Show or hide replace (Ctrl+H)', { icon: 'twist' }, () => {
      this.unfold(!!this.swapRow.hidden);
      (this.swapRow.hidden ? this.what : this.into).focus();
    });
    const toggles = OPTIONS.map(([name, label, title]) => {
      const b = button('option', title, label, () => this.flip(name));
      b.dataset.option = name;
      b.setAttribute('aria-pressed', 'false');
      return b;
    });
    this.swapRow = el(
      'div',
      'row',
      this.into,
      button('word', 'Replace this match (Enter)', 'Replace', () => this.swap()),
      button('word', 'Replace every match (Ctrl+Alt+Enter)', 'All', () => this.swapAll()),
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
          button('prev', 'Previous match (Shift+Enter)', { icon: 'up' }, () => this.step(true)),
          button('next', 'Next match (Enter)', { icon: 'down' }, () => this.step()),
        ),
        this.swapRow,
      ),
      button('shut', 'Close (Esc)', { icon: 'close' }, () => this.close()),
    );
    this.unfold(false);
    this.what.addEventListener('input', () => {
      this.done = 0;
      this.refresh();
      this.select(this.found.find(m => m.from >= editor.area.selectionStart) ?? this.found[0]);
    });
    this.into.addEventListener('input', () => {
      this.done = 0;
    });
    box.addEventListener('keydown', e => this.key(e));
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
    if (e.isComposing) return;
    const held = e.ctrlKey || e.metaKey;
    const letter = held && !e.altKey ? e.key.toLowerCase() : '';
    if (letter === 'f' && !e.shiftKey) this.open();
    else if ((letter === 'h' && !e.shiftKey) || (e.metaKey && e.altKey && e.code === 'KeyF')) this.open(true);
    else if (letter === 'g' || (e.key === 'F3' && !held && !e.altKey)) {
      if (!this.what.value) this.open();
      else {
        this.reveal();
        this.step(e.shiftKey);
      }
    } else return;
    e.preventDefault();
  }
  private reveal(): void {
    this.hooks.reach();
    if (this.shown) return;
    this.box.hidden = false;
    this.done = 0;
    this.refresh();
  }
  /** 帯を出して、打てるようにする。コードの中から開いたら、選んでいる文字か、カーソルのある言葉を探す */
  private open(swap = false): void {
    const { area, text } = this.editor;
    const from = area.selectionStart;
    const picked = text.slice(from, area.selectionEnd);
    const seed =
      document.activeElement !== area || picked.includes('\n') ? '' : picked || wordAt(text, area.selectionStart);
    const again = this.box.contains(document.activeElement);
    this.reveal();
    if (seed) {
      this.what.value = this.options.regex ? quote(seed) : seed;
      this.refresh();
      this.select(this.found.find(m => m.to >= from));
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
    this.refresh();
    this.editor.area.focus({ preventScroll: true });
    this.hooks.moved();
  }
  /** コードの欄で押した Esc でも閉じる。使ったら true */
  escape(e: KeyboardEvent): boolean {
    if (e.key !== 'Escape' || !this.shown) return false;
    this.close();
    return true;
  }

  /* ---------- 探す ---------- */

  /** 文字か探し方が変わったら、探し直す */
  refresh(): void {
    const list = this.shown ? seek(this.editor.text, { text: this.what.value, ...this.options }) : [];
    this.found = list ?? [];
    this.what.classList.toggle('no', !list);
    this.what.setAttribute('aria-invalid', String(!list));
    this.show();
  }
  /** 別のファイルを開いた */
  turn(): void {
    this.done = 0;
    this.refresh();
  }
  private show(): void {
    const { at, found, editor } = this;
    editor.mark(
      'found',
      found.filter(m => m !== at).map(m => [m.from, m.to]),
    );
    editor.mark('spot', at ? [[at.from, at.to]] : []);
    const text = !this.what.value
      ? ''
      : this.what.classList.contains('no')
        ? 'Invalid'
        : found.length
          ? `${at ? found.indexOf(at) + 1 : '?'} / ${found.length}`
          : 'None';
    if (this.count.value !== text) this.count.value = text;
  }
  private select(m: Found | undefined): void {
    if (!m) return;
    this.editor.select(m.from, m.to);
    this.show();
    this.hooks.moved();
  }
  /** 次か、前の一致へ。端まで来たら、反対の端へ回る */
  private step(back = false): void {
    const { found } = this;
    const { selectionStart, selectionEnd } = this.editor.area;
    this.select(
      back
        ? (found.findLast(m => m.to <= selectionStart) ?? found.at(-1))
        : (found.find(m => m.from >= selectionEnd) ?? found[0]),
    );
  }
  private flip(name: Option): void {
    this.options[name] = !this.options[name];
    this.box.querySelector(`[data-option="${name}"]`)?.setAttribute('aria-pressed', String(this.options[name]));
    this.refresh();
    if (!this.at) this.select(this.found.find(m => m.from >= this.editor.area.selectionStart) ?? this.found[0]);
    this.what.focus();
  }

  /* ---------- 置き換える ---------- */

  /** いまの一致を置き換えて、次へ進む。まだどれも選んでいなければ、選ぶだけ */
  private swap(): void {
    const { at } = this;
    if (at) this.write(at.from, at.to, fill(this.into.value, at, this.options.regex));
    this.step();
  }
  /** すべて置き換える。取り消しは一度で済む */
  private swapAll(): void {
    const { found, editor } = this;
    const last = found.at(-1);
    if (!last) return;
    const { from } = found[0];
    const all = fillAll(editor.text, found, this.into.value, this.options.regex);
    this.write(from, last.to, all.slice(from, all.length - (editor.text.length - last.to)), true);
    this.hooks.say(`Replaced: ${found.length}`);
  }
  private write(from: number, to: number, s: string, stay = false): void {
    if (this.editor.text.slice(from, to) !== s) this.done++;
    this.editor.replace(from, to, s, stay ? null : undefined);
  }

  /* ---------- 帯の中のキー ---------- */

  private key(e: KeyboardEvent): void {
    if (e.isComposing) return;
    const held = e.ctrlKey || e.metaKey;
    const input = closest(e, 'input');
    const letter = held && !e.altKey ? e.key.toLowerCase() : '';
    const option = e.altKey && !e.ctrlKey && OPTIONS.find(([, , , code]) => code === e.code);
    if (e.key === 'Escape') this.close();
    else if (option) this.flip(option[0]);
    else if (e.key === 'Enter' && held && e.altKey) this.swapAll();
    else if (e.key === 'Enter' && !held && !e.altKey && input) {
      if (input === this.into) this.swap();
      else this.step(e.shiftKey);
    } else if ((letter === 'z' || letter === 'y') && (!input || this.done)) {
      // 置き換えたばかりなら、欄に打った文字ではなく、コードを戻す
      if (letter === 'y' || e.shiftKey) this.editor.redo();
      else if (this.editor.undo()) this.done = Math.max(0, this.done - 1);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
}
