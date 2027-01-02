// 画面の下の知らせ。コードの下端に重ねて出し、何もなければ場所を取らない。
// 一言(と取り消しのボタン)は、読み終わる頃に消える。誤りと注意の一覧は、片付けるまで残る。

import { el } from './dom.ts';
import type { Editor } from './editor.ts';
import { tr } from './say.ts';

/** 誤りや注意。file がなければ main */
export interface Issue {
  message: string;
  from: number;
  to: number;
  file?: string | null;
}
type Go = (path: string, from: number, to: number) => void;

/** 一言を出しておく時間(ミリ秒)。長い文ほど長く出す */
const getDuration = (text: string) => Math.min(12_000, 4000 + text.length * 80);
const UNDO = 12_000; // 取り消せる間

export class Message {
  private readonly box: HTMLElement;
  private readonly editor: Editor;
  private readonly go: Go;
  /** saySeldom で知らせた時刻 */
  private told = 0;
  private readonly note = el('div', 'note');
  private readonly issues = el('div', 'issues');
  private timer = 0;
  /** go(場所, from, to) は、一覧を押したとき */
  constructor(box: HTMLElement, editor: Editor, go: Go) {
    this.box = box;
    this.editor = editor;
    this.go = go;
    box.append(this.note, this.issues);
  }

  /** 取り消すボタンを出しているか */
  get offering(): boolean {
    return !!this.note.querySelector('button');
  }

  /** stay なら、次の知らせまで残す */
  say = (text: string, stay = false): void => {
    this.show([tr(text)], stay ? null : getDuration(tr(text)));
  };
  private show(content: (string | Node)[], ms: number | null): void {
    clearTimeout(this.timer);
    this.note.replaceChildren(...content);
    if (ms !== null) this.fade(ms);
  }
  /** 見ていない間や、触っている間は消さない */
  private fade(ms: number): void {
    this.timer = window.setTimeout(() => {
      if (document.hidden || this.box.matches(':hover, :focus-within')) this.fade(ms);
      else this.hush();
    }, ms);
  }
  /** 一言を片付ける */
  hush(): void {
    this.show([], null);
  }
  /** 一覧も片付ける */
  clear(): void {
    this.hush();
    this.issues.replaceChildren();
  }
  /** 続けて何度も起きることの知らせ。1 秒に 1 回まで */
  saySeldom(text: string): void {
    if (performance.now() - this.told < 1000) return;
    this.told = performance.now();
    this.say(text);
  }
  /** 一度にいくつも知らせる */
  tell(texts: string[]): void {
    if (!texts.length) return;
    const rows = texts.map(s => el('div', '', tr(s)));
    this.show(rows, getDuration(rows.map(r => r.textContent).join('')));
  }

  /** 誤り(errors)と注意(warnings)を most 個まで並べる。なければ一覧を片付ける。押すとその場所へ移る */
  list(errors: Issue[], warnings: Issue[], most: number, title: string): void {
    const issues = [
      ...errors.map((e): [Issue, string] => [e, 'bad']),
      ...warnings.map((w): [Issue, string] => [w, 'warn']),
    ];
    const rows: HTMLElement[] = issues.slice(0, most).map(([e, kind]) => this.buildIssue(e, kind));
    if (issues.length > most) rows.at(-1)?.append(' ', tr(`(${issues.length - most} more)`));
    if (title && rows.length) {
      const head = document.createElement('div');
      head.textContent = tr(title);
      rows.unshift(head);
    }
    this.issues.replaceChildren(...rows);
  }
  private buildIssue(e: Issue, kind: string): HTMLElement {
    const file = e.file ?? 'main';
    const line = this.editor.read(file).slice(0, e.from).split('\n').length;
    const b = el('button', kind);
    const n = document.createElement('b');
    n.textContent = file === this.editor.path ? tr(`Line ${line}`) : `${file}:${line}`;
    b.append(n, tr(e.message));
    b.onclick = () => this.go(file, e.from, e.to);
    return b;
  }

  /** 知らせに、取り消すボタンを添える */
  offerUndo(text: string, undo: () => void): void {
    const b = el('button', 'undo', 'Undo');
    b.onclick = undo;
    this.show([tr(text), b], UNDO);
  }
}
