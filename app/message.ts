// 画面の下の知らせ。一言、誤りと注意の一覧、言葉の説明、取り消しのボタンのどれか一つを出す。

import type { Card } from '../src/lang/describe.ts';
import { el } from './dom.ts';
import type { Editor } from './editor.ts';
import { tr, join } from './say.ts';

/** 誤りや注意。file がなければ main */
export interface Issue {
  message: string;
  from: number;
  to: number;
  file?: string | null;
}
type Go = (path: string, from: number, to: number) => void;

export class Message {
  private readonly box: HTMLElement;
  private readonly editor: Editor;
  private readonly go: Go;
  /** seldom で知らせた時刻 */
  private told = 0;
  /** idle は、何もないときの文。go(場所, from, to) は、一覧を押したとき */
  constructor(box: HTMLElement, editor: Editor, { idle, go }: { idle: string; go: Go }) {
    this.box = box;
    this.editor = editor;
    this.go = go;
    box.dataset.idle = idle;
  }

  /** 押せるものを出しているか。その間は、ほかの知らせで上書きしない */
  get offering(): boolean {
    return !!this.box.querySelector('button');
  }

  say = (text: string): void => {
    this.box.textContent = tr(text);
  };
  /** 続けて何度も起きることの知らせ。1 秒に 1 回まで */
  seldom(text: string): void {
    if (performance.now() - this.told < 1000) return;
    this.told = performance.now();
    this.say(text);
  }
  /** 一度にいくつも知らせる。誤りの一覧のように押せるものが出ていれば、残して下に足す */
  tell(texts: string[]): void {
    if (!texts.length) return;
    const rows = texts.map(s => el('div', '', tr(s)));
    if (this.offering) this.box.append(...rows);
    else this.box.replaceChildren(...rows);
  }
  idle(): void {
    this.say(this.box.dataset.idle ?? '');
  }

  /** 誤り(errors)と注意(warnings)を most 個まで並べる。押すとその場所へ移る */
  list(errors: Issue[], warnings: Issue[], most: number, title: string): void {
    const issues = [
      ...errors.map((e): [Issue, string] => [e, 'bad']),
      ...warnings.map((w): [Issue, string] => [w, 'warn']),
    ];
    const rows: HTMLElement[] = issues.slice(0, most).map(([e, kind]) => this.issue(e, kind));
    if (issues.length > most) rows.at(-1)?.append(' ', tr(`(${issues.length - most} more)`));
    if (title) {
      const head = document.createElement('div');
      head.textContent = tr(title);
      rows.unshift(head);
    }
    this.box.replaceChildren(...rows);
  }
  private issue(e: Issue, kind: string): HTMLElement {
    const file = e.file ?? 'main';
    const line = this.editor.read(file).slice(0, e.from).split('\n').length;
    const b = el('button', kind);
    const n = document.createElement('b');
    n.textContent = file === this.editor.path ? tr(`Line ${line}`) : `${file}:${line}`;
    b.append(n, tr(e.message));
    b.onclick = () => this.go(file, e.from, e.to);
    return b;
  }

  /** 言葉の説明。card がなければ、出ていた説明を片付ける */
  gloss(card: Card | null): void {
    if (!card) {
      if (this.box.querySelector('.gloss')) this.idle();
      return;
    }
    const p = document.createElement('span');
    const title = document.createElement('b');
    p.className = 'gloss';
    title.textContent = card.title;
    p.append(title, join([card.text, card.note]));
    this.box.replaceChildren(p);
  }

  /** 知らせに、取り消すボタンを添える */
  offerUndo(text: string, undo: () => void): void {
    const b = el('button', 'undo', 'Undo');
    b.onclick = undo;
    this.say(text);
    this.box.append(b);
  }
}
