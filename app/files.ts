// ファイルの集まりに対する操作。文字だけを扱い、画面のことは知らない。
// 書き換えは、いつも [from, to, 文字] の並びで返す(後ろから順に当てればよい)。

import { findDifference } from './diff.ts';
import { collectNames } from '../src/lang/lint.ts';
import { parse } from '../src/lang/parser.ts';
import type { Files } from '../src/lang/modules.ts';
import { type DefSt, type Statement, filterByType } from '../src/lang/syntax.ts';

/** from から to までを text に替える書き換え */
export type Change = [from: number, to: number, text: string];
/** フォルダ 1 つと、その中身 */
export interface Folder {
  path: string;
  folders: Folder[];
  files: string[];
}
/** 保存するもの。folders は中身のないフォルダ、tabs は開いているタブ、shut は閉じているフォルダ、at は開いているファイル */
export interface Kept {
  main: string;
  files: Files;
  folders: string[];
  tabs: string[];
  shut: string[];
  at: string;
}

const HOME = { synth: 'synths', fx: 'fx', fn: 'fn' };
export const getName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
export const getFolder = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/** 打たれた名前を、使える場所の形に整える。使えない文字があれば null */
export function tidy(typed: string, folder = ''): string | null {
  const s = typed.trim().replace(/\.ferrode$/, '');
  const path = (s.startsWith('/') || !folder ? s : `${folder}/${s}`)
    .replace(/\s+/g, '-')
    .split('/')
    .filter(Boolean)
    .join('/');
  return /^[\p{L}\p{N}_-]+(\/[\p{L}\p{N}_-]+)*$/u.test(path) ? path : null;
}
/** makeName(1)、makeName(2)…のうち、isTaken でない最初のもの */
function findFirstFree(makeName: (i: number) => string, isTaken: (path: string) => boolean): string {
  for (let i = 1; ; i++) {
    const path = makeName(i);
    if (!isTaken(path)) return path;
  }
}
/** まだ使われていない場所。埋まっていれば -2、-3 を付ける */
export const findFree = (path: string, taken: Taken): string =>
  findFirstFree(
    i => (i === 1 ? path : `${path}-${i}`),
    p => taken.has(p),
  );

/** 同じ場所か、一方がもう一方のフォルダか。並べて置くと、import がどちらを指すか分からなくなる */
export const collides = (a: string, b: string): boolean => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
/**
 * incoming を入れる前に、手元のファイルをどこへ移すか。中身の違う同じ場所のものと、フォルダと重なるものを kept の下へ移す。
 * 隣に置くと、import dub のような行がそれも拾ってしまう
 */
export function makeWay(own: Files, folders: Iterable<string>, incoming: Record<string, string>): Map<string, string> {
  const names = Object.keys(incoming);
  const files = new Set([...own.keys(), ...names]);
  const has = (p: string) =>
    [...files].some(f => collides(f, p)) || [...folders].some(f => f === p || f.startsWith(`${p}/`));
  const moves = new Map<string, string>();
  for (const [path, text] of own) {
    const stays = Object.hasOwn(incoming, path) ? incoming[path] === text : !names.some(q => collides(path, q));
    if (stays) continue;
    // 途中のフォルダと同じ名前のファイルがあれば、末尾の番号を変えても避けられない
    const spot = findFirstFree(
      i => `kept${i === 1 ? '' : `-${i}`}/${path}`,
      p => [...files].some(f => p.startsWith(`${f}/`)),
    );
    const to = findFree(spot, { has });
    files.add(to);
    moves.set(path, to);
  }
  return moves;
}

/** もうある場所 */
type Taken = Pick<ReadonlySet<string>, 'has'>;

/** 組み立てている途中のフォルダ */
interface Growing {
  path: string;
  folders: Map<string, Growing>;
  files: string[];
}
/** フォルダとファイルの木。folders は、中身のないフォルダ */
export function buildTree(paths: Iterable<string>, folders: Iterable<string> = []): Folder {
  const root: Growing = { path: '', folders: new Map(), files: [] };
  const openNode = (dir: string) =>
    (dir ? dir.split('/') : []).reduce<Growing>((n, name) => {
      const next = n.folders.get(name) ?? {
        path: n.path ? `${n.path}/${name}` : name,
        folders: new Map(),
        files: [],
      };
      n.folders.set(name, next);
      return next;
    }, root);
  for (const f of folders) openNode(f);
  for (const p of paths) openNode(getFolder(p)).files.push(p);
  const order = (n: Growing): Folder => ({
    path: n.path,
    folders: [...n.folders.values()].sort((a, b) => a.path.localeCompare(b.path)).map(order),
    files: n.files.sort((a, b) => a.localeCompare(b)),
  });
  return order(root);
}

/** import の場所を move(場所) に書き換える */
export const repoint = (src: string, move: (path: string) => string): Change[] =>
  filterByType(parse(src).statements, 'import')
    .filter(s => move(s.path) !== s.path)
    .map(s => [s.pathFrom, s.pathTo, move(s.path)]);

const findEol = (src: string, i: number) => {
  const k = src.indexOf('\n', i);
  return k < 0 ? src.length : k;
};
/** import の行を足す所。すでにある import の下、なければ設定の下、それもなければ頭の注釈の下 */
function findImportSpot(src: string, statements: Statement[]) {
  const last = statements.findLast(s => s.type === 'import');
  if (last) return { at: findEol(src, last.from), before: '\n', after: '' };
  const first = statements.findIndex(s => s.type !== 'set');
  const set = statements[first < 0 ? statements.length - 1 : first - 1];
  if (set) return { at: findEol(src, set.from), before: '\n\n', after: '' };
  const head = /^(?:[ \t]*#[^\n]*\n)+(?=\s*\n)/.exec(src)?.[0].length ?? 0;
  return {
    at: head,
    before: head ? '\n' : '',
    after: src.slice(head).trim() ? (src[head] === '\n' ? '' : '\n\n') : '\n',
  };
}
/** path を import する書き換え。もう全体を取り込んでいれば null。名前を選ぶ import だけがあるときは、足りない名前をそこへ足す */
export function addImport(src: string, path: string, name: string | null = null): Change | null {
  const { statements } = parse(src);
  const all = filterByType(statements, 'import');
  if (all.some(s => !s.names && (s.path === path || path.startsWith(`${s.path}/`)))) return null;
  const names = name === null ? undefined : all.find(s => s.names && s.path === path)?.names;
  if (names) {
    const { to } = names[names.length - 1];
    return names.some(n => n.v === name) ? null : [to, to, `, ${name}`];
  }
  const { at, before, after } = findImportSpot(src, statements);
  return [at, at, `${before}import ${path}${after}`];
}

const isDef = (s: Statement): s is DefSt => s.type === 'synth' || s.type === 'fx' || s.type === 'fn';
export const findDefinitionAt = (statements: Statement[], pos: number): DefSt | null =>
  statements.filter(isDef).find(s => s.from <= pos && pos <= s.to) ?? null;

/**
 * 定義を一つ、別のファイルへ移す。その定義が使っている同じファイルの fn も一緒に移す。
 * statements は define が返したもの(import に gives がある)
 */
export function moveOut(
  src: string,
  statements: Statement[],
  st: DefSt,
  taken: Taken,
): { path: string; text: string; edit: Change; names: string[] } {
  const defs = statements.filter(isDef);
  const fns = new Map(defs.filter(s => s.type === 'fn').map(s => [s.name, s]));
  const group = new Set([st]);
  for (const s of group)
    for (const n of collectNames(s.body)) {
      const fn = fns.get(n);
      if (fn) group.add(fn);
    }
  const moved = defs.filter(s => group.has(s));
  const used = new Set(moved.flatMap(s => [...collectNames(s.body)]));
  // 上に付いた注釈も一緒に運ぶ
  const includeNotes = (from: number): number => {
    const above = src.slice(0, from).split(/(?<=\n)/);
    const notes = above.slice(above.findLastIndex(l => !/^\s*#/.test(l)) + 1);
    return from - notes.join('').length;
  };
  const spans = moved.map((s): [number, number] => [
    includeNotes(src.lastIndexOf('\n', s.from - 1) + 1),
    findEol(src, s.to),
  ]);
  const imports = filterByType(statements, 'import');
  const needs = imports.flatMap(s => {
    const own = (s.gives ?? []).filter(g => g.kind === 'fn' && used.has(g.name) && !fns.has(g.name));
    return own.length
      ? [s.names ? `import ${[...new Set(own.map(g => g.name))].join(', ')} from ${s.path}` : `import ${s.path}`]
      : [];
  });
  const path = findFree(`${HOME[st.type]}/${st.name}`, taken);
  const text = `${needs.length ? `${needs.join('\n')}\n\n` : ''}${spans.map(([a, b]) => src.slice(a, b).trimEnd()).join('\n\n')}\n`;
  // 移したものだけが使っていた import は、ここにはもう要らない
  const left = new Set(defs.filter(s => !group.has(s)).flatMap(s => [...collectNames(s.body)]));
  const idle = imports
    .filter(s => s.gives?.some(g => used.has(g.name)) && s.gives.every(g => g.kind === 'fn' && !left.has(g.name)))
    .map((s): [number, number] => [s.from, findEol(src, s.from)]);
  /** at から続く、空の行の後 */
  const skip = (at: number): number => at + (/^(?:[ \t]*\n)*/.exec(src.slice(at))?.[0].length ?? 0);
  const cut = [...spans, ...idle]
    .sort((x, y) => x[0] - y[0])
    .reduce(
      ({ text, at }, [a, b]) => {
        const kept = text + src.slice(at, a);
        return { text: kept, at: /(^|\n\s*\n|^\s*)$/.test(kept) ? skip(b) : Math.min(src.length, b + 1) };
      },
      { text: '', at: 0 },
    );
  const rest = cut.text + src.slice(cut.at);
  const add = addImport(rest, path);
  const next = add ? rest.slice(0, add[0]) + add[2] + rest.slice(add[1]) : rest;
  const { from, to, put } = findDifference(src, next);
  return { path, text, edit: [from, to, put], names: moved.map(s => s.name) };
}

/* ---------- 保存 ---------- */

/** 保存した文字から読み戻す。壊れていれば null */
export function unpack(json: string): Kept | null {
  try {
    const d: Partial<Record<keyof Kept, unknown>> | null = JSON.parse(json);
    if (typeof d?.main !== 'string') return null;
    const files = Object.entries(d.files ?? {}).filter(
      (f): f is [string, string] => typeof f[1] === 'string' && f[0] !== 'main' && tidy(f[0]) === f[0],
    );
    const list = (k: 'folders' | 'tabs' | 'shut') => {
      const v = d[k];
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    };
    return {
      main: d.main,
      files: new Map(files),
      folders: list('folders'),
      tabs: list('tabs').filter(p => files.some(([q]) => q === p)),
      at: files.find(([q]) => q === d.at)?.[0] ?? 'main',
      shut: list('shut'),
    };
  } catch {
    return null;
  }
}
export const pack = ({ main, files, ...rest }: Kept): string =>
  JSON.stringify({ main, files: Object.fromEntries(files), ...rest });
