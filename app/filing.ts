// ファイルに対する画面の操作。文字の書き換えは files.js、並べて見せるのは tree.js が受け持つ。

import { addImport, definitionAt, folderOf, free, moveOut, repoint } from './files.ts';

export class Filing {
  /**
   * open(場所) は開く、save() は保存。changed() はファイルが増減した後、
   * settle(quiet) は音の変わらない操作の後に呼ぶ。quiet は、ほかに反映待ちの変更がなかったか
   */
  constructor({ editor, tree, work, message, open, save, changed, settle }) {
    Object.assign(this, { editor, tree, work, message, open, save, changed, settle });
  }

  /** もう使われている場所 */
  get taken() {
    return new Set(['main', ...this.editor.files.keys(), ...this.tree.folders]);
  }

  rename(from, to, folder) {
    const { editor, tree } = this;
    const quiet = !this.work.waiting;
    const move = p => {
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
    this.settle(quiet);
    this.save();
    this.message.say(`Renamed to ${to}. The import lines follow`);
  }

  remove(path, folder) {
    const { editor, tree } = this;
    const gone = [...editor.files.keys()].filter(p => p === path || (folder && p.startsWith(`${path}/`)));
    const pages = gone.map(p => {
      tree.forget(p);
      return [p, editor.drop(p)];
    });
    const folders = [...tree.folders];
    const up = folderOf(path);
    tree.folders = new Set(folders.filter(f => f !== path && !f.startsWith(`${path}/`)));
    if (up && !tree.exists(up)) tree.folders.add(up); // 最後の一つを消しても、フォルダは残す
    this.changed();
    this.open(editor.path);
    this.message.offerUndo(`Deleted ${path}`, () => {
      tree.folders = new Set(folders);
      for (const [p, page] of pages) {
        if (editor.pages.has(p)) continue;
        editor.add(p, page.text);
        Object.assign(editor.pages.get(p), page);
      }
      this.changed();
      this.message.say(`${path} is back`);
    });
  }

  /** main から取り込む */
  bring(path) {
    const e = addImport(this.editor.read('main'), path);
    if (!e) return;
    const quiet = !this.work.waiting;
    this.editor.write('main', ...e);
    this.settle(quiet);
    this.message.say(`Added to main: import ${path}`);
  }

  /** カーソルのある定義。なければ null */
  get definition() {
    return definitionAt(this.work.analysis.statements, this.editor.area.selectionStart);
  }
  /** カーソルのある定義を、別のファイルへ移す */
  moveOut() {
    const { editor, tree } = this;
    const { src, statements } = this.work.analysis;
    const st = this.definition;
    if (!st) return;
    const { path, text, edit, names } = moveOut(src, statements, st, this.taken);
    const quiet = !this.work.waiting;
    const here = editor.path;
    editor.add(path, text);
    editor.write(here, ...edit);
    tree.reveal(path);
    tree.focus = path;
    this.settle(quiet);
    this.save();
    this.message.say(`Moved to ${path}: ${names.join(' ')}`);
  }

  /**
   * 曲例のファイルを入れる。同じ場所に別の中身があれば、kept の下へ移して残しておく。
   * 隣に置くと、import dub のような行がそれも拾ってしまう。戻り値は、移した先の一覧
   */
  install(files) {
    const { editor, tree } = this;
    const moved = [];
    for (const [path, text] of Object.entries(files)) {
      if (editor.files.has(path) && editor.files.get(path) !== text) {
        const to = free(`kept/${path}`, this.taken);
        editor.rename(path, to);
        tree.opened = tree.opened.map(p => (p === path ? to : p));
        moved.push(to);
      }
      if (!editor.files.has(path)) editor.add(path, text);
    }
    return moved;
  }
}
