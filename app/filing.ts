// ファイルに対する画面の操作。文字の書き換えは files.ts、並べて見せるのは tree.ts が受け持つ。

import type { DefSt } from '../src/lang/syntax.ts';
import type { Editor, Page } from './editor.ts';
import { addImport, findDefinitionAt, getFolder, makeWay, moveOut, repoint } from './files.ts';
import type { Message } from './message.ts';
import type { Tree } from './tree.ts';
import type { Work } from './work.ts';

interface Parts {
  editor: Editor;
  tree: Tree;
  work: Work;
  message: Message;
  /** ファイルを開く */
  open: (path: string) => void;
  save: () => void;
  /** ファイルが増減した後に呼ぶ */
  onChange: () => void;
  /** 音の変わらない操作の後に呼ぶ。quiet は、ほかに反映待ちの変更がなかったか */
  settle: (quiet: boolean) => void;
}

export class Filing {
  private readonly parts: Parts;
  constructor(parts: Parts) {
    this.parts = parts;
  }

  /** もう使われている場所 */
  private get taken(): Set<string> {
    return new Set(['main', ...this.parts.editor.files.keys(), ...this.parts.tree.folders]);
  }

  rename(from: string, to: string, folder: boolean): void {
    const { editor, tree } = this.parts;
    const quiet = !this.parts.work.waiting;
    const move = (p: string) => {
      if (p === from) return to;
      return folder && p.startsWith(`${from}/`) ? to + p.slice(from.length) : p;
    };
    for (const p of [...editor.files.keys()]) if (move(p) !== p) editor.rename(p, move(p));
    for (const p of ['main', ...editor.files.keys()]) {
      for (const e of repoint(editor.read(p), move).reverse()) editor.write(p, ...e);
    }
    tree.opened = tree.opened.map(move);
    tree.folders = new Set([...tree.folders].map(move));
    tree.shut = new Set([...tree.shut].map(move));
    this.parts.message.clear(); // 前の名前のままの一覧は、押しても開けない
    this.parts.settle(quiet);
    this.parts.save();
    this.parts.message.say(`Renamed to ${to}`);
  }

  remove(path: string, folder: boolean): void {
    const { editor, tree } = this.parts;
    const gone = [...editor.files.keys()].filter(p => p === path || (folder && p.startsWith(`${path}/`)));
    const pages = gone.map((p): [string, Page] => {
      tree.forget(p);
      return [p, editor.drop(p)];
    });
    const folders = [...tree.folders];
    const up = getFolder(path);
    tree.folders = new Set(folders.filter(f => f !== path && !f.startsWith(`${path}/`)));
    if (up && !tree.exists(up)) tree.folders.add(up); // 最後の一つを消しても、フォルダは残す
    this.parts.message.clear();
    this.parts.onChange();
    this.parts.open(editor.path);
    this.parts.message.offerUndo(`Deleted ${path}`, () => {
      tree.folders = new Set(folders);
      for (const [p, page] of pages) {
        if (editor.pages.has(p)) continue;
        editor.add(p, page.text);
        Object.assign(editor.getPage(p), page);
      }
      this.parts.onChange();
      this.parts.message.say(`${path} is back`);
    });
  }

  /** main から取り込む */
  bring(path: string): void {
    const e = addImport(this.parts.editor.read('main'), path);
    if (!e) return;
    const quiet = !this.parts.work.waiting;
    this.parts.editor.write('main', ...e);
    this.parts.settle(quiet);
    this.parts.message.say(`Added to main: import ${path}`);
  }

  /** カーソルのある定義。なければ null */
  get definition(): DefSt | null {
    return findDefinitionAt(this.parts.work.analysis.statements, this.parts.editor.area.selectionStart);
  }
  /** カーソルのある定義を、別のファイルへ移す */
  moveOut(): void {
    const { editor, tree } = this.parts;
    const { src, statements } = this.parts.work.analysis;
    const st = this.definition;
    if (!st) return;
    const { path, text, edit, names } = moveOut(src, statements, st, this.taken);
    const quiet = !this.parts.work.waiting;
    const here = editor.path;
    editor.add(path, text);
    editor.write(here, ...edit);
    tree.reveal(path);
    tree.focus = path;
    this.parts.settle(quiet);
    this.parts.save();
    this.parts.message.say(`Moved to ${path}: ${names.join(' ')}`);
  }

  /** ファイルを入れる。重なる手元のファイルは、kept の下へ移して残しておく。戻り値は、移した先の一覧 */
  install(files: Record<string, string>): string[] {
    const { editor, tree } = this.parts;
    const moves = makeWay(editor.files, tree.folders, files);
    for (const [from, to] of moves) editor.rename(from, to);
    tree.opened = tree.opened.map(p => moves.get(p) ?? p);
    for (const [path, text] of Object.entries(files)) {
      tree.folders = new Set([...tree.folders].filter(f => f !== path && !f.startsWith(`${path}/`))); // 中身のないフォルダ
      if (!editor.files.has(path)) editor.add(path, text);
    }
    return [...moves.values()];
  }
}
