// 入力中の診断。打つ手が止まったら誤りと注意に線を引き、画面の下に知らせる。

import type { Analysis } from '../src/lang/assist.ts';
import type { Editor, Span } from './editor.ts';
import type { Issue, Message } from './message.ts';
import type { Work } from './work.ts';

interface Hooks {
  /** ファイルの印を付け直す */
  redraw: () => void;
}

const getSpan = (i: Issue): Span => [i.from, i.to];
const getFile = (i: Issue) => i.file ?? 'main';
/** 書き足して場所がずれても、同じ誤りとみなす */
const isSame = (a: Issue, b: Issue) => getFile(a) === getFile(b) && a.message === b.message;

export class Diagnosis {
  private readonly editor: Editor;
  private readonly work: Work;
  private readonly message: Message;
  private readonly hooks: Hooks;
  private timers: number[] = [];
  /** 画面の下に出している誤りと注意 */
  private listed: Issue[] = [];
  constructor(editor: Editor, work: Work, message: Message, hooks: Hooks) {
    this.editor = editor;
    this.work = work;
    this.message = message;
    this.hooks = hooks;
  }

  /** 打つ手が止まったら調べる。カーソルのある文は書きかけなので、もう少し待ってから知らせる */
  schedule(): void {
    this.cancel();
    this.timers = [window.setTimeout(() => this.check(false), 350), window.setTimeout(() => this.check(true), 1400)];
  }
  cancel(): void {
    for (const t of this.timers) clearTimeout(t);
  }

  /** all でなければ、カーソルのある行と文の分は待たせる */
  check(all: boolean): void {
    const a = this.work.analysis;
    const caret = this.editor.area.selectionStart;
    const { text } = this.editor;
    const line = { from: text.slice(0, caret).lastIndexOf('\n') + 1, to: `${text}\n`.indexOf('\n', caret) };
    const st = a.statements.find(s => s.from <= caret && caret <= s.to);
    const isWithin = (i: Issue, at: { from: number; to: number }) => at.from <= i.from && i.from <= at.to;
    const isWriting = (i: Issue) => isWithin(i, line) || (st && isWithin(i, st));
    const errors = a.errors.filter(e => all || !isWriting(e));
    const warnings = a.warnings.filter(w => all || !isWriting(w));
    this.mark(errors, warnings);
    this.hooks.redraw();
    if (!all) return;
    // ほかのファイルの分は、出していたもののうち、まだ直っていないものを残す
    const { whole } = this.work;
    const filterOthers = (now: Issue[]) =>
      now.filter(i => getFile(i) !== this.editor.path && this.listed.some(l => isSame(l, i)));
    const [bad, warn] = [filterOthers(whole.errors), filterOthers(whole.warnings)];
    this.list(
      [...errors, ...bad],
      [...warnings.filter(w => !warn.includes(w)), ...warn],
      1 + bad.length + warn.length,
      '',
    );
  }
  private list(errors: Issue[], warnings: Issue[], most: number, title: string): void {
    this.message.list(errors, warnings, most, title);
    this.listed = [...errors, ...warnings];
  }
  private mark(errors: Issue[], warnings: Issue[]): void {
    this.editor.mark('error', errors.map(getSpan));
    this.editor.mark('warn', warnings.map(getSpan));
  }

  /** 反映した結果を知らせる。何もなければ note を出す */
  report(errors: Issue[], warnings: Issue[], note: string): void {
    const a = this.work.analysis; // 線を引くのは、開いているファイルの分だけ
    this.mark(a.errors, a.warnings);
    const title = errors.length ? 'Lines with errors keep playing their last working version. The rest is applied' : '';
    this.list(errors, warnings, errors.length ? 6 : 3, title);
    if (note && !errors.length) this.message.say(note);
    else this.message.hush();
  }

  /** 開いているファイルの pos にある誤りと注意 */
  findIssuesAt(pos: number): (Issue & { bad?: boolean })[] {
    return filterIssuesAt(this.work.analysis, pos);
  }
}
/** 調べた結果 a の、pos にある誤りと注意 */
export function filterIssuesAt(a: Analysis, pos: number): (Issue & { bad?: boolean })[] {
  const isHit = (i: Issue) => i.from <= pos && pos < i.to;
  const errors = a.errors.filter(isHit);
  return [...errors.map(e => ({ message: e.message, from: e.from, to: e.to, bad: true })), ...a.warnings.filter(isHit)];
}
