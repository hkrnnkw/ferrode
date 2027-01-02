// 入力中の診断。打つ手が止まったら誤りと注意に線を引き、カーソルを置いた言葉の説明を下に出す。

import { describe } from '../src/lang/assist.ts';
import type { Editor, Span } from './editor.ts';
import type { Issue, Message } from './message.ts';
import type { Work } from './work.ts';

interface Hooks {
  /** 候補を出している間 true */
  hinting: () => boolean;
  /** ファイルの印を付け直す */
  redraw: () => void;
}

const span = (i: Issue): Span => [i.from, i.to];

export class Diagnosis {
  private readonly editor: Editor;
  private readonly work: Work;
  private readonly message: Message;
  private readonly hooks: Hooks;
  private timers: number[] = [];
  private resting = 0;
  /** 入力中の知らせを画面の下に出しているか */
  private spoken = false;
  /** 手が止まったときの文字。打っている最中は、説明より操作の結果を優先する */
  private still = '';
  constructor(editor: Editor, work: Work, message: Message, hooks: Hooks) {
    this.editor = editor;
    this.work = work;
    this.message = message;
    this.hooks = hooks;
    document.addEventListener('selectionchange', () => this.rest());
  }

  /** いまの文字を、打ち終えたものとして覚える */
  catchUp(): void {
    this.still = this.editor.text;
  }

  /** 打つ手が止まったら調べる。カーソルのある文は書きかけなので、もう少し待ってから知らせる */
  later(): void {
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
    const within = (i: Issue, at: { from: number; to: number }) => at.from <= i.from && i.from <= at.to;
    const writing = (i: Issue) => within(i, line) || (st && within(i, st));
    const errors = a.errors.filter(e => all || !writing(e));
    const warnings = a.warnings.filter(w => all || !writing(w));
    this.mark(errors, warnings);
    this.hooks.redraw();
    if (!all) return;
    this.catchUp();
    if (errors.length + warnings.length) {
      this.message.list(errors, warnings, 1, '');
      this.spoken = true;
    } else if (this.spoken) {
      this.message.idle();
      this.spoken = false;
    }
  }
  private mark(errors: Issue[], warnings: Issue[]): void {
    this.editor.mark('error', errors.map(span));
    this.editor.mark('warn', warnings.map(span));
  }

  /** 反映した結果を知らせる。何もなければ note を出す */
  report(errors: Issue[], warnings: Issue[], note: string): void {
    const a = this.work.analysis; // 線を引くのは、開いているファイルの分だけ
    this.mark(a.errors, a.warnings);
    this.spoken = false;
    if (errors.length) {
      const title = 'Lines with errors keep playing their last working version. The rest is applied';
      this.message.list(errors, warnings, 6, title);
    } else if (warnings.length) this.message.list([], warnings, 3, note);
    else if (note) this.message.say(note);
    else this.message.idle();
  }

  /** 開いているファイルの pos にある誤りと注意 */
  issuesAt(pos: number): (Issue & { bad?: boolean })[] {
    const a = this.work.analysis;
    const hit = (i: Issue) => i.from <= pos && pos < i.to;
    const errors = a.errors.filter(hit).map(e => ({ message: e.message, from: e.from, to: e.to, bad: true }));
    return [...errors, ...a.warnings.filter(hit)];
  }

  /** カーソルを置いた言葉の説明を下に出す。マウスのない画面やキーボードだけの操作でも読めるように */
  private rest(): void {
    clearTimeout(this.resting);
    const { area } = this.editor;
    const at = area.selectionStart;
    if (document.activeElement !== area || at !== area.selectionEnd) return;
    this.resting = window.setTimeout(() => {
      if (this.message.offering || this.hooks.hinting() || this.editor.text !== this.still) {
        this.catchUp();
        return;
      }
      const a = this.work.analysis;
      this.message.gloss(describe(a, at) ?? (at ? describe(a, at - 1) : null));
    }, 260);
  }
}
