// 入力中の診断。打つ手が止まったら誤りと注意に線を引き、カーソルを置いた言葉の説明を下に出す。

import { describe } from '../src/lang/assist.js';

const span = i => [i.from, i.to];

export class Diagnosis {
  /** hinting() は候補を出している間 true。redraw() は、ファイルの印を付け直す */
  constructor(editor, work, message, { hinting, redraw }) {
    Object.assign(this, { editor, work, message, hinting, redraw, timers: [], resting: 0 });
    this.spoken = false; // 入力中の知らせを画面の下に出しているか
    this.still = ''; // 手が止まったときの文字。打っている最中は、説明より操作の結果を優先する
    document.addEventListener('selectionchange', () => this.rest());
  }

  /** いまの文字を、打ち終えたものとして覚える */
  catchUp() {
    this.still = this.editor.text;
  }

  /** 打つ手が止まったら調べる。カーソルのある文は書きかけなので、もう少し待ってから知らせる */
  later() {
    this.cancel();
    this.timers = [setTimeout(() => this.check(false), 350), setTimeout(() => this.check(true), 1400)];
  }
  cancel() {
    this.timers.forEach(clearTimeout);
  }

  /** all でなければ、カーソルのある行と文の分は待たせる */
  check(all) {
    const a = this.work.analysis;
    const caret = this.editor.area.selectionStart;
    const line = s => this.editor.text.slice(0, s).split('\n').length;
    const st = a.statements.find(s => s.from <= caret && caret <= s.to);
    const here = line(caret);
    const writing = i => line(i.from) === here || (st && st.from <= i.from && i.from <= st.to);
    const errors = a.errors.filter(e => all || !writing(e));
    const warnings = a.warnings.filter(w => all || !writing(w));
    this.mark(errors, warnings);
    this.redraw();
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
  mark(errors, warnings) {
    this.editor.mark('error', errors.map(span));
    this.editor.mark('warn', warnings.map(span));
  }

  /** 反映した結果を知らせる。何もなければ note を出す */
  report(errors, warnings, note) {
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
  issuesAt(pos) {
    const a = this.work.analysis;
    const hit = i => i.from <= pos && pos < i.to;
    const errors = a.errors.filter(hit).map(e => ({ message: e.message, from: e.from, to: e.to, bad: true }));
    return [...errors, ...a.warnings.filter(hit)];
  }

  /** カーソルを置いた言葉の説明を下に出す。マウスのない画面やキーボードだけの操作でも読めるように */
  rest() {
    clearTimeout(this.resting);
    const { area } = this.editor;
    const at = area.selectionStart;
    if (document.activeElement !== area || at !== area.selectionEnd) return;
    this.resting = setTimeout(() => {
      if (this.message.offering || this.hinting() || this.editor.text !== this.still) {
        this.catchUp();
        return;
      }
      const a = this.work.analysis;
      this.message.gloss(describe(a, at) ?? (at ? describe(a, at - 1) : null));
    }, 260);
  }
}
