// ファイルの木と、開いているファイルのタブ。並べて選ばせるだけで、文字の中身には触らない。

import { ICONS } from './icons.ts';
import { tr } from './say.ts';
import { folderOf, nameOf, tidy, treeOf } from './files.ts';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const icon = (cls, name, title) => {
  const b = el('button', cls);
  b.type = 'button';
  b.innerHTML = ICONS[name];
  b.title = title;
  b.setAttribute('aria-label', title);
  return b;
};

export class Tree {
  /**
   * paths() は main のほかの場所、at() は開いている場所。
   * open(場所, 続けて打つか)・create・rename・remove・bring は、選ばれた操作を実行する。marks(path) は { bad, due, idle } を返す
   */
  constructor(nav, tabs, hooks) {
    Object.assign(this, {
      nav,
      tabs,
      hooks,
      folders: new Set(),
      shut: new Set(),
      opened: [],
      edit: null,
      focus: 'main',
    });
    this.bar = nav.appendChild(el('div', 'bar'));
    this.list = nav.appendChild(el('ul'));
    this.list.setAttribute('role', 'tree');
    this.list.setAttribute('aria-label', 'Files');
    const file = icon('new', 'file', 'New file. A path like synths/lead makes the folder too');
    const folder = icon('new', 'folder', 'New folder');
    this.toggles = [nav, tabs].map(() => {
      const b = icon('fold', 'tree', 'Show or hide the files (Ctrl+B)');
      b.onclick = () => this.show(!this.shown, true);
      return b;
    });
    file.onclick = () => this.fresh('file');
    folder.onclick = () => this.fresh('folder');
    this.bar.append(this.toggles[0], file, folder);
    this.strip = el('div', 'strip');
    this.strip.setAttribute('role', 'tablist');
    this.strip.setAttribute('aria-label', 'Open files');
    tabs.prepend(this.toggles[1], this.strip);
    this.list.addEventListener('click', e => this.click(e));
    this.list.addEventListener('keydown', e => this.key(e));
    this.list.addEventListener('focusin', e => {
      const li = e.target.closest('li');
      if (li?.dataset.path) this.focus = li.dataset.path;
    });
    this.strip.addEventListener('click', e => {
      const t = e.target.closest('.tab');
      if (!t) return;
      if (e.target.closest('.shut')) this.close(t.dataset.path);
      else this.hooks.open(t.dataset.path, e.detail > 0);
    });
    this.strip.addEventListener('auxclick', e => {
      const t = e.target.closest('.tab');
      if (t && e.button === 1) {
        e.preventDefault();
        this.close(t.dataset.path);
      }
    });
  }

  get shown() {
    return document.body.classList.contains('files');
  }
  /** by が true なら、押した人のいる所へ焦点を渡す */
  show(on, by = false) {
    document.body.classList.toggle('files', on);
    for (const t of this.toggles) t.setAttribute('aria-expanded', on);
    this.edit = null;
    this.draw();
    if (by) {
      this.toggles[on ? 0 : 1].focus();
      this.hooks.shown(on);
    }
  }

  /** ファイルを開いた後に呼ぶ。木では、そこまでのフォルダを開いておく */
  reveal(path) {
    if (path !== 'main' && !this.opened.includes(path)) this.opened.push(path);
    for (let d = folderOf(path); d; d = folderOf(d)) this.shut.delete(d);
    this.focus = path;
    this.draw();
    this.strip.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  close(path) {
    const i = this.opened.indexOf(path);
    if (i < 0) return;
    this.opened.splice(i, 1);
    if (this.hooks.at() === path) this.hooks.open(this.opened[Math.min(i, this.opened.length - 1)] ?? 'main');
    else this.draw();
  }
  forget(path) {
    this.opened = this.opened.filter(p => p !== path);
  }

  draw() {
    const had = this.list.contains(document.activeElement) && !document.activeElement.matches('input');
    const rows = [];
    const at = this.hooks.at();
    const row = (path, kind, depth) => {
      if (this.edit?.path === path && !this.edit.fresh) return rows.push(this.input(depth));
      const li = el('li', kind);
      const m = kind === 'file' ? this.hooks.marks(path) : this.hooks.within(path);
      li.dataset.path = path;
      li.style.setProperty('--in', depth);
      li.setAttribute('role', 'treeitem');
      li.setAttribute('aria-level', depth + 1);
      if (kind === 'folder') li.setAttribute('aria-expanded', !this.shut.has(path));
      else li.setAttribute('aria-selected', path === at);
      for (const k of ['bad', 'due', 'idle']) li.classList.toggle(k, !!m[k]);
      li.title = [path, m.about].filter(Boolean).map(tr).join('\n');
      const twist = el('i');
      twist.innerHTML = path === 'main' ? ICONS.main : kind === 'folder' ? ICONS.twist : '';
      li.append(twist, el('span', '', nameOf(path)));
      if (path !== 'main') {
        if (kind === 'file' && m.idle) li.append(icon('bring', 'bring', 'Import into main'));
        li.append(icon('ren', 'pen', 'Rename or move (F2)'), icon('del', 'bin', 'Delete (Del)'));
        for (const b of li.querySelectorAll('button')) b.tabIndex = -1;
      }
      rows.push(li);
    };
    const walk = (n, depth) => {
      for (const f of n.folders) {
        row(f.path, 'folder', depth);
        if (!this.shut.has(f.path)) walk(f, depth + 1);
      }
      if (this.edit?.fresh && this.edit.path === n.path) rows.push(this.input(depth));
      for (const p of n.files) row(p, 'file', depth);
    };
    row('main', 'file', 0);
    walk(treeOf(this.hooks.paths(), this.folders), 0);
    this.list.replaceChildren(...rows);
    const live = rows.find(r => r.dataset.path === this.focus) ?? rows[0];
    for (const r of rows) if (r.dataset.path) r.tabIndex = r === live ? 0 : -1;
    if (this.edit) this.list.querySelector('input').focus();
    else if (had) live.focus({ preventScroll: true });

    this.strip.replaceChildren(
      ...['main', ...this.opened].map(p => {
        const t = el('div', 'tab');
        const b = el('button', 'name', nameOf(p));
        const m = this.hooks.marks(p);
        t.dataset.path = p;
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', p === at);
        b.title = p;
        for (const k of ['bad', 'due']) t.classList.toggle(k, !!m[k]);
        t.append(b);
        if (p !== 'main') t.append(icon('shut', 'close', 'Close this tab. The file stays'));
        return t;
      }),
    );
  }

  /* ---------- 名前の入力 ---------- */

  fresh(kind) {
    if (!this.shown) this.show(true);
    const li = this.list.querySelector('li[tabindex="0"]');
    const path = li?.classList.contains('folder') ? this.focus : folderOf(this.focus ?? '');
    this.edit = { path: this.exists(path) ? path : '', kind, fresh: true };
    this.shut.delete(this.edit.path);
    this.draw();
  }
  exists(folder) {
    return (
      this.folders.has(folder) ||
      this.hooks.paths().some(p => p.startsWith(`${folder}/`)) ||
      [...this.folders].some(f => f.startsWith(`${folder}/`))
    );
  }
  isFolder(path) {
    return !this.hooks.paths().includes(path) && path !== 'main';
  }

  input(depth) {
    const { path, kind, fresh } = this.edit;
    const li = el('li', `edit ${kind}`);
    const box = el('input');
    const i = el('i');
    li.style.setProperty('--in', depth);
    li.setAttribute('role', 'none');
    i.innerHTML = kind === 'folder' ? ICONS.twist : '';
    Object.assign(box, { spellcheck: false, autocapitalize: 'off', autocomplete: 'off', value: fresh ? '' : path });
    box.setAttribute('aria-label', kind === 'folder' ? 'Folder name' : 'File name');
    li.append(i, box);
    if (!fresh) queueMicrotask(() => box.setSelectionRange(path.lastIndexOf('/') + 1, path.length));
    let done = false;
    const end = keep => {
      if (done) return;
      const typed = box.value.trim();
      const to = keep && typed ? tidy(typed, fresh ? path : '') : null;
      if (keep && typed && to !== path) {
        const no = !to
          ? 'Names take letters, numbers, - and _. Use / for folders'
          : this.taken(to, kind)
            ? `"${to}" already exists`
            : !fresh && kind === 'folder' && to.startsWith(`${path}/`)
              ? 'A folder cannot go inside itself'
              : null;
        if (no) {
          this.hooks.say(no);
          box.classList.add('no');
          if (keep !== 'blur') return;
        }
        done = true;
        this.edit = null;
        if (no) return this.draw();
        this.focus = to;
        if (!fresh) this.hooks.rename(path, to, kind === 'folder');
        else if (kind === 'folder') {
          this.folders.add(to);
          this.hooks.save();
        } else this.hooks.create(to);
      } else {
        done = true;
        this.edit = null;
      }
      this.draw();
      if (keep !== 'blur' && document.activeElement === document.body)
        this.list.querySelector('li[tabindex="0"]')?.focus();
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
  taken(to) {
    return (
      to === 'main' ||
      to.startsWith('main/') ||
      this.hooks.paths().some(p => p === to || p.startsWith(`${to}/`) || to.startsWith(`${p}/`)) ||
      this.folders.has(to)
    );
  }

  /* ---------- 操作 ---------- */

  click(e) {
    const li = e.target.closest('li');
    const path = li?.dataset.path;
    const b = e.target.closest('button');
    if (!path) return;
    this.focus = path;
    if (b) this.act(b.className, path);
    else if (li.classList.contains('folder')) this.fold(path);
    else this.hooks.open(path, true);
  }
  act(what, path) {
    if (what === 'ren') {
      this.edit = { path, kind: this.isFolder(path) ? 'folder' : 'file' };
      this.draw();
    } else if (what === 'del') this.hooks.remove(path, this.isFolder(path));
    else if (what === 'bring') this.hooks.bring(path);
  }
  fold(path, shut = !this.shut.has(path)) {
    this.shut[shut ? 'add' : 'delete'](path);
    this.hooks.save();
    this.draw();
  }

  key(e) {
    const li = e.target.closest('li');
    const path = li?.dataset.path;
    if (!path || e.ctrlKey || e.metaKey || e.altKey) return;
    const rows = [...this.list.children].filter(r => r.dataset.path);
    const i = rows.indexOf(li);
    const folder = li.classList.contains('folder');
    const go = r => {
      if (!r) return;
      li.tabIndex = -1;
      r.tabIndex = 0;
      r.focus();
    };
    const act = {
      ArrowDown: () => go(rows[i + 1]),
      ArrowUp: () => go(rows[i - 1]),
      Home: () => go(rows[0]),
      End: () => go(rows.at(-1)),
      ArrowRight: () => {
        if (folder) this.shut.has(path) ? this.fold(path, false) : go(rows[i + 1]);
      },
      ArrowLeft: () => {
        if (folder && !this.shut.has(path)) this.fold(path, true);
        else go(rows.find(r => r.dataset.path === folderOf(path)));
      },
      Enter: () => (folder ? this.fold(path) : this.hooks.open(path, true)),
      ' ': () => (folder ? this.fold(path) : this.hooks.open(path)),
      F2: () => path !== 'main' && this.act('ren', path),
      Delete: () => path !== 'main' && this.act('del', path),
    }[e.key];
    if (act) {
      e.preventDefault();
      act();
    }
  }
}
