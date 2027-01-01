// 書いている文字と、反映した文字。二つの違いが「まだ反映していない変更」になる。

import { analyze, contents, look } from '../src/lang/assist.ts';
import { reached } from '../src/lang/modules.ts';
import { tr } from './say.ts';

export class Work {
  /** program() は、書き損じた行の代わりに使う、いまの Program */
  constructor(editor, program) {
    Object.assign(this, { editor, program });
    this.draft = null; // いまの文字を調べた結果
    this.live = new Set(); // いまの文字で、main から import をたどって届くファイル
    this.view = null;
    this.applied = ''; // 反映した main の文字
    this.appliedFiles = new Map();
    this.reach = new Set(); // 反映した曲が使っているファイル
    this.wants = []; // 反映した曲が import と書いた場所。まだ存在しないものも含む
  }

  /* ---------- 調べる ---------- */

  /** いまの文字すべてを調べた結果。演奏中の Program は変えない */
  get whole() {
    const { draft, editor } = this;
    if (draft?.src === editor.read('main') && draft.files === editor.files) return draft;
    return this.study();
  }
  /** 文字が同じでも、いまの Program から調べ直す */
  study() {
    const a = analyze(this.editor.read('main'), this.program(), this.editor.files);
    this.draft = a;
    this.view = null;
    this.live = reached(a.statements, a.modules);
    return a;
  }
  /** 開いているファイルから見た結果。使える言葉も誤りも、そのファイルのもの */
  get analysis() {
    const of = this.whole;
    const { path } = this.editor;
    if (this.view?.of !== of || this.view.path !== path)
      this.view = { of, path, seen: look(of, path === 'main' ? null : path) };
    return this.view.seen;
  }
  /** main のトラックの文 */
  track(name) {
    return this.whole.statements.find(s => s.type === 'track' && s.name === name);
  }

  /* ---------- 反映 ---------- */

  /** 調べた結果 a の文字を、反映済みとして覚える */
  take(a) {
    this.applied = a.src;
    this.appliedFiles = a.files;
    this.reach = reached(a.statements, a.modules);
    this.wants = [a, ...[...this.reach].map(p => a.modules.get(p))].flatMap(x =>
      x.statements.filter(s => s.type === 'import').map(s => s.path),
    );
  }
  /** 反映した曲が取り込んでいるファイル */
  get imported() {
    return new Map([...this.appliedFiles].filter(([p]) => this.reach.has(p)));
  }
  /** いま鳴っている曲が使っているファイルか。import した先にまだないものも含む */
  uses(path) {
    return this.reach.has(path) || this.wants.some(w => path === w || path.startsWith(`${w}/`));
  }

  /** 反映していない変更のあるファイルか */
  unsaved(path) {
    const { editor } = this;
    if (path === 'main') return editor.read('main') !== this.applied;
    return this.appliedFiles.get(path) !== editor.files.get(path) && this.uses(path);
  }
  /** 反映していない変更が、どこかにあるか */
  get waiting() {
    if (this.unsaved('main')) return true;
    const { files } = this.editor;
    return (
      files !== this.appliedFiles &&
      [...new Set([...files.keys(), ...this.appliedFiles.keys()])].some(p => this.unsaved(p))
    );
  }

  /* ---------- 木に付ける印 ---------- */

  /** ファイルの印。bad は誤り、due は反映待ち、idle は main から使われていない */
  marks(path) {
    const a = this.whole;
    const due = this.unsaved(path);
    if (path === 'main') {
      const about = 'The file that plays. Tracks and settings live here';
      return { bad: a.errors.some(e => !e.file), due, idle: false, about };
    }
    const idle = !this.live.has(path);
    const list = contents(a, path);
    const about = [
      list.length ? `Defines: ${list.map(d => d.name).join(' ')}` : 'Nothing is defined here yet',
      idle && 'Not imported by main',
    ];
    return { bad: !!a.modules.get(path)?.errors.length, due, idle, about: about.filter(Boolean).map(tr).join('\n') };
  }
  /** フォルダの印。閉じている間は、中のファイルの印を代わりに見せる */
  marksWithin(dir, shut) {
    const all = [...this.editor.files.keys()].filter(p => p.startsWith(`${dir}/`)).map(p => this.marks(p));
    return {
      bad: shut && all.some(m => m.bad),
      due: shut && all.some(m => m.due),
      idle: all.length > 0 && all.every(m => m.idle),
    };
  }
}
