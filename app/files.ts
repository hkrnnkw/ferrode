// ファイルの集まりに対する操作。文字だけを扱い、画面のことは知らない。
// 書き換えは、いつも [from, to, 文字] の並びで返す(後ろから順に当てればよい)。

import { parse } from '../src/lang/parser.ts';
import { DEFS } from '../src/lang/modules.ts';

const HOME = { synth: 'synths', fx: 'fx', fn: 'fn' };
export const nameOf = path => path.slice(path.lastIndexOf('/') + 1);
export const folderOf = path => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/** 打たれた名前を、使える場所の形に整える。使えない文字があれば null */
export function tidy(typed, folder = '') {
  const s = typed.trim().replace(/\.ferrode$/, '');
  const path = (s.startsWith('/') || !folder ? s : `${folder}/${s}`)
    .replace(/\s+/g, '-')
    .split('/')
    .filter(Boolean)
    .join('/');
  return /^[\p{L}\p{N}_-]+(\/[\p{L}\p{N}_-]+)*$/u.test(path) ? path : null;
}
/** まだ使われていない場所。埋まっていれば -2、-3 を付ける */
export function free(path, taken) {
  let p = path;
  for (let i = 2; taken.has(p); i++) p = `${path}-${i}`;
  return p;
}

/** フォルダとファイルの木。folders は、中身のないフォルダ */
export function treeOf(paths, folders = []) {
  const root = { path: '', folders: new Map(), files: [] };
  const at = dir =>
    (dir ? dir.split('/') : []).reduce((n, name) => {
      if (!n.folders.has(name))
        n.folders.set(name, { path: n.path ? `${n.path}/${name}` : name, folders: new Map(), files: [] });
      return n.folders.get(name);
    }, root);
  for (const f of folders) at(f);
  for (const p of paths) at(folderOf(p)).files.push(p);
  const order = n => ({
    path: n.path,
    folders: [...n.folders.values()].sort((a, b) => a.path.localeCompare(b.path)).map(order),
    files: n.files.sort((a, b) => a.localeCompare(b)),
  });
  return order(root);
}

/** import の場所を move(場所) に書き換える */
export const repoint = (src, move) =>
  parse(src)
    .statements.filter(s => s.type === 'import' && move(s.path) !== s.path)
    .map(s => [s.pathFrom, s.pathTo, move(s.path)]);

const eol = (src, i) => {
  const k = src.indexOf('\n', i);
  return k < 0 ? src.length : k;
};
/** import の行を足す所。すでにある import の下、なければ設定の下、それもなければ頭の注釈の下 */
function importSpot(src, statements) {
  const last = statements.findLast(s => s.type === 'import');
  if (last) return { at: eol(src, last.from), before: '\n', after: '' };
  const first = statements.findIndex(s => s.type !== 'set');
  const set = statements[first < 0 ? statements.length - 1 : first - 1];
  if (set) return { at: eol(src, set.from), before: '\n\n', after: '' };
  const head = /^(?:[ \t]*#[^\n]*\n)+(?=\s*\n)/.exec(src)?.[0].length ?? 0;
  return {
    at: head,
    before: head ? '\n' : '',
    after: src.slice(head).trim() ? (src[head] === '\n' ? '' : '\n\n') : '\n',
  };
}
/** path を import する書き換え。もう全体を取り込んでいれば null。名前を選ぶ import だけがあるときは、足りない名前をそこへ足す */
export function addImport(src, path, name = null) {
  const { statements } = parse(src);
  const all = statements.filter(s => s.type === 'import');
  if (all.some(s => !s.names && (s.path === path || path.startsWith(`${s.path}/`)))) return null;
  const some = name && all.find(s => s.names && s.path === path);
  if (some)
    return some.names.some(n => n.v === name) ? null : [some.names.at(-1).to, some.names.at(-1).to, `, ${name}`];
  const { at, before, after } = importSpot(src, statements);
  return [at, at, `${before}import ${path}${after}`];
}

const namesIn = (e, out = new Set()) => {
  if (e.v !== undefined && e.op !== 'num') out.add(e.v);
  for (const b of e.binds ?? []) namesIn(b.expr, out);
  if (e.body) namesIn(e.body, out);
  for (const a of e.args ?? []) namesIn(a, out);
  return out;
};
export const definitionAt = (statements, pos) =>
  statements.find(s => DEFS.includes(s.type) && s.from <= pos && pos <= s.to) ?? null;

/**
 * 定義を一つ、別のファイルへ移す。その定義が使っている同じファイルの fn も一緒に移す。
 * statements は調べ終わったもの(import の gives が入っている)
 * @returns {{ path, text, edit: [from, to, 文字], names: string[] }}
 */
export function moveOut(src, statements, st, taken) {
  const fns = new Map(statements.filter(s => s.type === 'fn').map(s => [s.name, s]));
  const group = new Set([st]);
  for (const s of group) for (const n of namesIn(s.body)) if (fns.has(n)) group.add(fns.get(n));
  const moved = statements.filter(s => group.has(s));
  const used = new Set(moved.flatMap(s => [...namesIn(s.body)]));
  // 上に付いた注釈も一緒に運ぶ
  const spans = moved.map(s => {
    let from = src.lastIndexOf('\n', s.from - 1) + 1;
    for (;;) {
      const up = src.lastIndexOf('\n', from - 2) + 1;
      if (from === 0 || !/^\s*#/.test(src.slice(up, from))) break;
      from = up;
    }
    return [from, eol(src, s.to)];
  });
  const needs = statements
    .filter(s => s.type === 'import')
    .flatMap(s => {
      const own = (s.gives ?? []).filter(g => g.kind === 'fn' && used.has(g.name) && !fns.has(g.name));
      return own.length
        ? [s.names ? `import ${[...new Set(own.map(g => g.name))].join(', ')} from ${s.path}` : `import ${s.path}`]
        : [];
    });
  const path = free(`${HOME[st.type]}/${st.name}`, taken);
  const text = `${needs.length ? `${needs.join('\n')}\n\n` : ''}${spans.map(([a, b]) => src.slice(a, b).trimEnd()).join('\n\n')}\n`;
  // 移したものだけが使っていた import は、ここにはもう要らない
  const left = new Set(
    statements.filter(s => DEFS.includes(s.type) && !group.has(s)).flatMap(s => [...namesIn(s.body)]),
  );
  const idle = statements
    .filter(
      s =>
        s.type === 'import' &&
        s.gives?.some(g => used.has(g.name)) &&
        s.gives.every(g => g.kind === 'fn' && !left.has(g.name)),
    )
    .map(s => [s.from, eol(src, s.from)]);
  let rest = '';
  let at = 0;
  for (const [a, b] of [...spans, ...idle].sort((x, y) => x[0] - y[0])) {
    rest += src.slice(at, a);
    at = b;
    if (/(^|\n\s*\n|^\s*)$/.test(rest))
      while (at < src.length && /\s/.test(src[at]) && /^[ \t]*\n/.test(src.slice(at))) at = eol(src, at) + 1;
    else at = Math.min(src.length, at + 1);
  }
  rest += src.slice(at);
  const add = addImport(rest, path);
  const next = add ? rest.slice(0, add[0]) + add[2] + rest.slice(add[1]) : rest;
  let a = 0;
  let z = 0;
  const n = Math.min(src.length, next.length);
  while (a < n && src[a] === next[a]) a++;
  while (z < n - a && src[src.length - 1 - z] === next[next.length - 1 - z]) z++;
  return { path, text, edit: [a, src.length - z, next.slice(a, next.length - z)], names: moved.map(s => s.name) };
}

/* ---------- 保存 ---------- */

/** 保存した文字から読み戻す。壊れていれば null */
export function unpack(json) {
  try {
    const d = JSON.parse(json);
    if (typeof d?.main !== 'string') return null;
    const files = Object.entries(d.files ?? {}).filter(
      ([p, t]) => typeof t === 'string' && p !== 'main' && tidy(p) === p,
    );
    const list = k => (Array.isArray(d[k]) ? d[k].filter(x => typeof x === 'string') : []);
    return {
      main: d.main,
      files: new Map(files),
      folders: list('folders'),
      tabs: list('tabs').filter(p => files.some(([q]) => q === p)),
      at: files.some(([q]) => q === d.at) ? d.at : 'main',
      shut: list('shut'),
    };
  } catch {
    return null;
  }
}
export const pack = ({ main, files, ...rest }) => JSON.stringify({ main, files: Object.fromEntries(files), ...rest });
