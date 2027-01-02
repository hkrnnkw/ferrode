// 書いている文字と、反映した文字。二つの違いが「まだ反映していない変更」になる。

import { type Analysis, analyze, listContents, look } from '../src/lang/assist.ts';
import { type Files, findReached } from '../src/lang/modules.ts';
import type { Program } from '../src/lang/program.ts';
import { type TrackSt, filterByType } from '../src/lang/syntax.ts';
import type { Editor } from './editor.ts';
import { tr } from './say.ts';

/** ファイルの印。bad は誤り、due は反映待ち、idle は main から使われていない */
export interface Marks {
  bad: boolean;
  due: boolean;
  idle: boolean;
  about?: string;
}

const NOTHING = analyze('');

export class Work {
  private readonly editor: Editor;
  private readonly getProgram: () => Program;
  /** いまの文字を調べた結果 */
  private draft: Analysis | null = null;
  /** suppose で調べた結果 */
  private guess: Analysis | null = null;
  /** いまの文字で、main から import をたどって届くファイル */
  private live = new Set<string>();
  private view: { of: Analysis; path: string; seen: Analysis } | null = null;
  /** 反映した main の文字 */
  applied = '';
  /** 反映を頼まれるまで、何も調べない。調べると画面が固まる曲かもしれないとき */
  held = false;
  appliedFiles: Files = new Map();
  /** 反映した曲が使っているファイル */
  private reach = new Set<string>();
  /** 反映した曲が import と書いた場所。まだ存在しないものも含む */
  private wants: string[] = [];
  /** 前に remark で見た、反映待ちのファイル */
  private marked = '';
  /** getProgram() は、書き損じた行の代わりに使う、いまの Program */
  constructor(editor: Editor, getProgram: () => Program) {
    this.editor = editor;
    this.getProgram = getProgram;
  }

  /* ---------- 調べる ---------- */

  /** いまの文字すべてを調べた結果。演奏中の Program は変えない */
  get whole(): Analysis {
    const { draft, editor } = this;
    if (this.held) return NOTHING;
    if (draft?.src === editor.read('main') && draft.files === editor.files) return draft;
    return this.study();
  }
  /** 文字が同じでも、いまの Program から調べ直す */
  study(): Analysis {
    const a = analyze(this.editor.read('main'), this.getProgram(), this.editor.files);
    this.draft = a;
    this.view = null;
    this.held = false;
    this.live = findReached(a.statements, a.modules);
    return a;
  }
  /** 開いているファイルから見た結果。使える言葉も誤りも、そのファイルのもの */
  get analysis(): Analysis {
    const of = this.whole;
    const { path } = this.editor;
    if (this.view?.of !== of || this.view.path !== path)
      this.view = { of, path, seen: look(of, path === 'main' ? null : path) };
    return this.view.seen;
  }
  /** 反映した曲の文字が src だったとしたら。文字が同じ間は使い回す */
  suppose(src: string): Analysis {
    const { guess, appliedFiles } = this;
    if (guess?.src === src && guess.files === appliedFiles) return guess;
    return (this.guess = look(analyze(src, this.getProgram(), appliedFiles), null));
  }
  /** main のトラックの文 */
  findTrack(name: string): TrackSt | undefined {
    return filterByType(this.whole.statements, 'track').find(s => s.name === name);
  }

  /* ---------- 反映 ---------- */

  /** 反映待ちのファイルが、前に見たときから変わったか */
  remark(): boolean {
    const now = [...this.editor.pages.keys()].filter(p => this.isUnsaved(p)).join();
    const changed = now !== this.marked;
    this.marked = now;
    return changed;
  }

  /** 調べた結果 a の文字を、反映済みとして覚える */
  take(a: Analysis): void {
    this.applied = a.src;
    this.appliedFiles = a.files;
    this.reach = findReached(a.statements, a.modules);
    this.wants = [a, ...[...this.reach].flatMap(p => a.modules.get(p) ?? [])].flatMap(x =>
      filterByType(x.statements, 'import').map(s => s.path),
    );
  }
  /** 反映した曲が取り込んでいるファイル */
  get imported(): Files {
    return new Map([...this.appliedFiles].filter(([p]) => this.reach.has(p)));
  }
  /** いま鳴っている曲が使っているファイルか。import した先にまだないものも含む */
  private uses(path: string): boolean {
    return this.reach.has(path) || this.wants.some(w => path === w || path.startsWith(`${w}/`));
  }

  /** 反映していない変更のあるファイルか */
  isUnsaved(path: string): boolean {
    const { editor } = this;
    if (path === 'main') return editor.read('main') !== this.applied;
    return this.appliedFiles.get(path) !== editor.files.get(path) && this.uses(path);
  }
  /** 反映していない変更が、どこかにあるか */
  get waiting(): boolean {
    if (this.isUnsaved('main')) return true;
    const { files } = this.editor;
    return (
      files !== this.appliedFiles &&
      [...new Set([...files.keys(), ...this.appliedFiles.keys()])].some(p => this.isUnsaved(p))
    );
  }

  /* ---------- 木に付ける印 ---------- */

  /** ファイルの印 */
  getMarks(path: string): Marks {
    const a = this.whole;
    const due = this.isUnsaved(path);
    if (path === 'main') {
      const about = 'The file that plays. Tracks and settings live here';
      return { bad: a.errors.some(e => !e.file), due, idle: false, about };
    }
    const idle = !this.live.has(path);
    const list = listContents(a, path);
    const about = [
      list.length ? `Defines: ${list.map(d => d.name).join(' ')}` : 'Nothing is defined here yet',
      idle && 'Not imported by main',
    ];
    return {
      bad: !!a.modules.get(path)?.errors.length,
      due,
      idle,
      about: about.flatMap(s => (s ? tr(s) : [])).join('\n'),
    };
  }
  /** フォルダの印。閉じている間は、中のファイルの印を代わりに見せる */
  getMarksWithin(dir: string, shut: boolean): Marks {
    const all = [...this.editor.files.keys()].filter(p => p.startsWith(`${dir}/`)).map(p => this.getMarks(p));
    return {
      bad: shut && all.some(m => m.bad),
      due: shut && all.some(m => m.due),
      idle: all.length > 0 && all.every(m => m.idle),
    };
  }
}
