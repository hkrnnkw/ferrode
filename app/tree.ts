// ファイルの木と、開いているファイルのタブ。並べて選ばせるだけで、文字の中身には触らない。

import { findClosest, el } from './dom.ts';
import { type Icon, ICONS } from './icons.ts';
import { tr } from './say.ts';
import type { Marks } from './work.ts';
import { type Folder, collides, getFolder, getName, tidy, buildTree } from './files.ts';

/** ファイルの行のボタンがすること。見た目の class も同じ名前にする */
type Act = 'bring' | 'ren' | 'del';
const makeIcon = (cls: string, name: Icon, title: string) => {
  const b = el('button', cls);
  b.type = 'button';
  b.innerHTML = ICONS[name];
  b.title = title;
  b.setAttribute('aria-label', title);
  return b;
};
const makeActButton = (act: Act, name: Icon, title: string) => {
  const b = makeIcon(act, name, title);
  b.dataset.act = act;
  return b;
};

type Kind = 'file' | 'folder';
interface Hooks {
  /** main のほかの場所 */
  listPaths: () => string[];
  /** 開いている場所 */
  getPath: () => string;
  getMarks: (path: string) => Marks;
  /** フォルダの印 */
  getMarksWithin: (dir: string) => Marks;
  say: (text: string) => void;
  save: () => void;
  /** 押して出した・しまった */
  onShow: (on: boolean) => void;
  /** type は、続けて打つつもりか */
  open: (path: string, type?: boolean) => void;
  create: (path: string) => void;
  rename: (from: string, to: string, folder: boolean) => void;
  remove: (path: string, folder: boolean) => void;
  bring: (path: string) => void;
}

export class Tree {
  private readonly hooks: Hooks;
  private readonly bar: HTMLElement;
  private readonly list: HTMLElement;
  private readonly strip: HTMLElement;
  /** 一覧を出す・しまうボタン。一覧の中と、タブの隣 */
  private readonly toggles: HTMLButtonElement[];
  /** 中身のないフォルダ */
  folders = new Set<string>();
  /** 閉じているフォルダ */
  shut = new Set<string>();
  /** タブで開いているファイル */
  opened: string[] = [];
  /** 名前を打っている所。fresh なら新しく作る */
  edit: { path: string; kind: Kind; fresh?: boolean } | null = null;
  focus = 'main';
  constructor(nav: HTMLElement, tabs: HTMLElement, hooks: Hooks) {
    this.hooks = hooks;
    this.bar = nav.appendChild(el('div', 'bar'));
    this.list = nav.appendChild(el('ul'));
    this.list.setAttribute('role', 'tree');
    this.list.setAttribute('aria-label', 'Files');
    const file = makeIcon('new', 'file', 'New file. A path like synths/lead makes the folder too');
    const folder = makeIcon('new', 'folder', 'New folder');
    this.toggles = [nav, tabs].map(() => {
      const b = makeIcon('fold', 'tree', 'Show or hide the files (Ctrl+B)');
      b.onclick = () => this.show(!this.shown, true);
      return b;
    });
    file.onclick = () => this.startNew('file');
    folder.onclick = () => this.startNew('folder');
    this.bar.append(this.toggles[0], file, folder);
    this.strip = el('div', 'strip');
    this.strip.setAttribute('role', 'tablist');
    this.strip.setAttribute('aria-label', 'Open files');
    tabs.prepend(this.toggles[1], this.strip);
    this.list.addEventListener('click', e => this.click(e));
    this.list.addEventListener('keydown', e => this.handleKey(e));
    this.list.addEventListener('focusin', e => {
      const li = findClosest(e, 'li');
      if (li?.dataset.path) this.focus = li.dataset.path;
    });
    this.strip.addEventListener('click', e => {
      const path = findClosest(e, '.tab')?.dataset.path;
      if (!path) return;
      if (findClosest(e, '.shut')) this.close(path);
      else this.hooks.open(path, e.detail > 0);
    });
    this.strip.addEventListener('auxclick', e => {
      const path = findClosest(e, '.tab')?.dataset.path;
      if (path && e.button === 1) {
        e.preventDefault();
        this.close(path);
      }
    });
  }

  get shown(): boolean {
    return document.body.classList.contains('files');
  }
  /** by が true なら、押した人のいる所へ焦点を渡す */
  show(on: boolean, by = false): void {
    document.body.classList.toggle('files', on);
    for (const t of this.toggles) t.setAttribute('aria-expanded', String(on));
    this.edit = null;
    this.draw();
    if (by) {
      this.toggles[on ? 0 : 1].focus();
      this.hooks.onShow(on);
    }
  }

  /** ファイルを開いた後に呼ぶ。木では、そこまでのフォルダを開いておく */
  reveal(path: string): void {
    if (path !== 'main' && !this.opened.includes(path)) this.opened.push(path);
    for (let d = getFolder(path); d; d = getFolder(d)) this.shut.delete(d);
    this.focus = path;
    this.draw();
    this.strip.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  private close(path: string): void {
    const i = this.opened.indexOf(path);
    if (i < 0) return;
    this.opened.splice(i, 1);
    if (this.hooks.getPath() === path) this.hooks.open(this.opened[Math.min(i, this.opened.length - 1)] ?? 'main');
    else this.draw();
  }
  forget(path: string): void {
    this.opened = this.opened.filter(p => p !== path);
  }

  draw(): void {
    const had = this.list.contains(document.activeElement) && !document.activeElement?.matches('input');
    const rows: HTMLElement[] = [];
    const at = this.hooks.getPath();
    const buildRow = (path: string, kind: Kind, depth: number) => {
      if (this.edit?.path === path && !this.edit.fresh) {
        rows.push(this.buildInput(this.edit, depth));
        return;
      }
      const li = el('li', kind);
      const m = kind === 'file' ? this.hooks.getMarks(path) : this.hooks.getMarksWithin(path);
      li.dataset.path = path;
      li.style.setProperty('--in', String(depth));
      li.setAttribute('role', 'treeitem');
      li.setAttribute('aria-level', String(depth + 1));
      if (kind === 'folder') li.setAttribute('aria-expanded', String(!this.shut.has(path)));
      else li.setAttribute('aria-selected', String(path === at));
      for (const k of ['bad', 'due', 'idle'] as const) li.classList.toggle(k, !!m[k]);
      li.title = [path, m.about].flatMap(s => (s ? tr(s) : [])).join('\n');
      const twist = el('i');
      twist.innerHTML = path === 'main' ? ICONS.main : kind === 'folder' ? ICONS.twist : '';
      li.append(twist, el('span', '', getName(path)));
      if (path !== 'main') {
        if (kind === 'file' && m.idle) li.append(makeActButton('bring', 'bring', 'Import into main'));
        li.append(makeActButton('ren', 'pen', 'Rename or move (F2)'), makeActButton('del', 'bin', 'Delete (Del)'));
        for (const b of li.querySelectorAll('button')) b.tabIndex = -1;
      }
      rows.push(li);
    };
    const walk = (n: Folder, depth: number) => {
      for (const f of n.folders) {
        buildRow(f.path, 'folder', depth);
        if (!this.shut.has(f.path)) walk(f, depth + 1);
      }
      if (this.edit?.fresh && this.edit.path === n.path) rows.push(this.buildInput(this.edit, depth));
      for (const p of n.files) buildRow(p, 'file', depth);
    };
    buildRow('main', 'file', 0);
    walk(buildTree(this.hooks.listPaths(), this.folders), 0);
    this.list.replaceChildren(...rows);
    const live = rows.find(r => r.dataset.path === this.focus) ?? rows[0];
    for (const r of rows) if (r.dataset.path) r.tabIndex = r === live ? 0 : -1;
    if (this.edit) this.list.querySelector('input')?.focus();
    else if (had) live.focus({ preventScroll: true });

    this.strip.replaceChildren(
      ...['main', ...this.opened].map(p => {
        const t = el('div', 'tab');
        const b = el('button', 'name', getName(p));
        const m = this.hooks.getMarks(p);
        t.dataset.path = p;
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(p === at));
        b.title = p;
        for (const k of ['bad', 'due'] as const) t.classList.toggle(k, !!m[k]);
        t.append(b);
        if (p !== 'main') t.append(makeIcon('shut', 'close', 'Close tab'));
        return t;
      }),
    );
  }

  /* ---------- 名前の入力 ---------- */

  private startNew(kind: Kind): void {
    if (!this.shown) this.show(true);
    const li = this.list.querySelector('li[tabindex="0"]');
    const path = li?.classList.contains('folder') ? this.focus : getFolder(this.focus);
    this.edit = { path: this.exists(path) ? path : '', kind, fresh: true };
    this.shut.delete(this.edit.path);
    this.draw();
  }
  exists(folder: string): boolean {
    return (
      this.folders.has(folder) ||
      this.hooks.listPaths().some(p => p.startsWith(`${folder}/`)) ||
      [...this.folders].some(f => f.startsWith(`${folder}/`))
    );
  }
  private isFolder(path: string): boolean {
    return !this.hooks.listPaths().includes(path) && path !== 'main';
  }

  private buildInput(edit: NonNullable<Tree['edit']>, depth: number): HTMLElement {
    const { path, kind, fresh } = edit;
    const li = el('li', `edit ${kind}`);
    const box = el('input');
    const i = el('i');
    li.style.setProperty('--in', String(depth));
    li.setAttribute('role', 'none');
    i.innerHTML = kind === 'folder' ? ICONS.twist : '';
    Object.assign(box, { spellcheck: false, autocapitalize: 'off', autocomplete: 'off', value: fresh ? '' : path });
    box.setAttribute('aria-label', kind === 'folder' ? 'Folder name' : 'File name');
    li.append(i, box);
    if (!fresh) queueMicrotask(() => box.setSelectionRange(path.lastIndexOf('/') + 1, path.length));
    /** keep は、打った名前を使うか。'blur' は、ほかの所へ移ったとき */
    const end = (keep: boolean | 'blur') => {
      if (this.edit !== edit) return; // もう終わっている
      const typed = box.value.trim();
      const to = keep && typed ? tidy(typed, fresh ? path : '') : null;
      if (keep && typed && to !== path) {
        const no = !to
          ? 'Names take letters, numbers, - and _. Use / for folders'
          : this.isTaken(to)
            ? `"${to}" already exists`
            : !fresh && kind === 'folder' && to.startsWith(`${path}/`)
              ? 'A folder cannot go inside itself'
              : null;
        if (no) {
          this.hooks.say(no);
          box.classList.add('no');
          if (keep !== 'blur') return;
        }
        this.edit = null;
        if (no || !to) {
          this.draw();
          return;
        }
        this.focus = to;
        if (!fresh) this.hooks.rename(path, to, kind === 'folder');
        else if (kind === 'folder') {
          this.folders.add(to);
          this.hooks.save();
        } else this.hooks.create(to);
      } else {
        this.edit = null;
      }
      this.draw();
      if (keep !== 'blur' && document.activeElement === document.body)
        this.list.querySelector<HTMLElement>('li[tabindex="0"]')?.focus();
    };
    box.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        end(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        end(false);
      }
    });
    box.addEventListener('blur', () => {
      if (box.isConnected) end('blur');
    });
    box.addEventListener('input', () => box.classList.remove('no'));
    return li;
  }
  /** ファイルとフォルダに同じ名前を付けると、import がどちらを指すか分からなくなる */
  private isTaken(to: string): boolean {
    return (
      to === 'main' ||
      to.startsWith('main/') ||
      this.hooks.listPaths().some(p => collides(p, to)) ||
      this.folders.has(to)
    );
  }

  /* ---------- 操作 ---------- */

  private click(e: MouseEvent): void {
    const li = findClosest(e, 'li');
    const path = li?.dataset.path;
    const b = findClosest(e, 'button');
    if (!path) return;
    this.focus = path;
    if (b) this.act(b.dataset.act as Act, path);
    else if (li?.classList.contains('folder')) this.fold(path);
    else this.hooks.open(path, true);
  }
  private act(what: Act, path: string): void {
    if (what === 'ren') {
      this.edit = { path, kind: this.isFolder(path) ? 'folder' : 'file' };
      this.draw();
    } else if (what === 'del') this.hooks.remove(path, this.isFolder(path));
    else this.hooks.bring(path);
  }
  private fold(path: string, shut = !this.shut.has(path)): void {
    this.shut[shut ? 'add' : 'delete'](path);
    this.hooks.save();
    this.draw();
  }

  private handleKey(e: KeyboardEvent): void {
    const li = findClosest(e, 'li');
    const path = li?.dataset.path;
    if (!li || !path || e.ctrlKey || e.metaKey || e.altKey) return;
    const rows = [...this.list.querySelectorAll<HTMLElement>('li')].filter(r => r.dataset.path);
    const i = rows.indexOf(li);
    const folder = li.classList.contains('folder');
    const go = (r: HTMLElement | undefined) => {
      if (!r) return;
      li.tabIndex = -1;
      r.tabIndex = 0;
      r.focus();
    };
    const keys: Record<string, () => unknown> = {
      ArrowDown: () => go(rows[i + 1]),
      ArrowUp: () => go(rows[i - 1]),
      Home: () => go(rows[0]),
      End: () => go(rows.at(-1)),
      ArrowRight: () => {
        if (folder) this.shut.has(path) ? this.fold(path, false) : go(rows[i + 1]);
      },
      ArrowLeft: () => {
        if (folder && !this.shut.has(path)) this.fold(path, true);
        else go(rows.find(r => r.dataset.path === getFolder(path)));
      },
      Enter: () => (folder ? this.fold(path) : this.hooks.open(path, true)),
      ' ': () => (folder ? this.fold(path) : this.hooks.open(path)),
      F2: () => path !== 'main' && this.act('ren', path),
      Delete: () => path !== 'main' && this.act('del', path),
    };
    const act = keys[e.key];
    if (act) {
      e.preventDefault();
      act();
    }
  }
}
