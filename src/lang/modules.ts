// ファイルと import。音色・fx・部品をファイルごとに分け、名前の届く範囲もファイルごとに持つ。
//
// 決まりごと
//   main 以外のファイルに書けるのは synth・fn・fx と import だけ。音の並びと設定は main に書く
//   場所はいつも、いちばん上から書く(synths/lead)。フォルダの名前を書けば、中のファイルすべて
//   取り込むのは、そのファイルが自分で定義した名前だけ。ほかから取り込んだ名前は、また貸ししない
//   同じ名前を自分でも定義していれば、自分のものを使う

import { makeCounter } from '../core/counter.ts';
import { Meter, meter } from '../core/meter.ts';
import { getOldArgs, isStandard, markStandard, RENAMED } from './names.ts';
import { type ListBrought, parse, LangError, STAGES, suggest } from './parser.ts';
import { PRELUDE } from './prelude.ts';
import { type Broken, type FnDef, type Fns, defineFn, resolveBody, digest } from './resolve.ts';
import { type At, type DefSt, type Given, type ImportSt, type Kind, type Statement, filterByType } from './syntax.ts';
import type { Def } from '../dsp/protocol.ts';

/** 場所 → 文字。main のほかのファイル */
export type Files = ReadonlyMap<string, string>;

/** 自分で定義したもの。誤りのあるものは、前の版か Broken が入る */
export interface Own {
  fn: Fns;
  synth: Map<string, Def | Broken>;
  fx: Map<string, Def | Broken>;
}
/** 使える名前すべて。broken は、書いてはあるが使えない音色 */
export interface Scope {
  fns: Fns;
  synths: Map<string, Def>;
  fx: Map<string, Def | Broken>;
  broken: Set<string>;
}
export type Attempt = (owner: string | null, f: () => void) => void;
/** 一つのファイルの定義を調べた結果 */
export interface Defined extends Scope {
  /** もとの文。import には、取り込んだ名前と読んだファイルが加わる */
  statements: Statement[];
  /** トラックに書けるパラメータの名前 */
  params: Set<string>;
  own: Own;
  failed: Set<string>;
  /** 投げられた誤りを、errors と failed に入れる */
  attempt: Attempt;
}
export interface Module extends Defined {
  path: string;
  src: string;
  errors: LangError[];
}
/** 調べ終えたファイルすべて。id と after は、どの結果に続けて作ったか */
export class Modules extends Map<string, Module> {
  id?: number;
  after?: number;
}
type Getter = (path: string) => Module | undefined;
/** どこから取り込んだ名前か */
type Brought = Map<string, { def: FnDef | Def | Broken; path: string }>;

/** どの音色にも使えるパラメータ */
export const PARAMS = ['gain', 'pan', 'len', 'lpf', 'res', 'hpf', 'drive', 'crush', 'room', 'echo', 'glide'];
export const DEFS: readonly Kind[] = ['synth', 'fn', 'fx'];

/** 音色と fx は同じ定義の形をしている。違いは in を読むか、freq を読むかだけ */
export function defineSynth(st: DefSt, fns: Fns): Def {
  for (const p of st.params)
    if (Object.hasOwn(STAGES, p.name) || PARAMS.includes(p.name))
      throw new LangError(
        `"${p.name}" is already a transform or parameter, so it cannot name an argument`,
        p.from,
        p.to,
      );
  if (Object.hasOwn(STAGES, st.name) || PARAMS.includes(st.name))
    throw new LangError(
      `"${st.name}" is already a transform or parameter, so it cannot name a sound`,
      st.nameFrom,
      st.nameTo,
    );
  const params = st.params.map(({ name, value }) => ({ name, value: value as number })); // 構文解析で、初期値があることを確かめてある
  const body = resolveBody(st, fns);
  return { name: st.name, id: `${st.name}:${digest(JSON.stringify([params, body]))}`, params, body };
}

/** 「| 名前」が何を指すかあいまいにならないようにする */
function checkFxName({ name, from, to }: At & { name: string }, params: Set<string>, synths: Map<string, Def>): void {
  if (params.has(name)) throw new LangError(`"${name}" is already a sound argument, so it cannot name an fx`, from, to);
  if (synths.has(name)) throw new LangError(`"${name}" is already a sound, so it cannot name an fx`, from, to);
}

export const BUILTIN: { fns: Fns; fx: Map<string, Def>; synths: Map<string, Def> } = (() => {
  const { statements, errors } = parse(PRELUDE);
  if (errors.length) throw errors[0];
  const fns: Fns = new Map();
  const pickType = (t: Kind) => filterByType(statements, t);
  for (const s of pickType('fn')) fns.set(s.name, defineFn(s, fns));
  return {
    fns,
    fx: new Map(pickType('fx').map(s => [s.name, markStandard(defineSynth(s, fns))])),
    synths: new Map(pickType('synth').map(s => [s.name, markStandard(defineSynth(s, fns))])),
  };
})();

/** 前の名前でも引ける表。同じ名前を自分で定義していても、前の名前は標準のものを指す */
const addOldNames = (table: Map<string, Def>, names: Readonly<Record<string, string>>): Map<string, Def> =>
  new Map([
    ...table,
    ...Object.entries(names).flatMap(([old, now]): [string, Def][] => {
      const def = table.get(now);
      return def ? [[old, def]] : [];
    }),
  ]);
const RENEWED: readonly string[] = [
  ...Object.values(RENAMED.synth),
  ...Object.values(RENAMED.fx),
  ...[...BUILTIN.synths.keys()].flatMap(n => Object.values(getOldArgs(n, true))),
];
/** 名前を変えた標準のもののうち、自分で付けた名前とぶつかるものを外す。どれも前の名前で使える */
function yieldNames(scope: Scope, fx: Iterable<string>): void {
  const mine = new Set(fx);
  for (const [n, d] of scope.fx) if (!isStandard(d)) mine.add(n);
  for (const n of RENEWED) {
    if (mine.has(n) && isStandard(scope.synths.get(n))) scope.synths.delete(n);
    const isNamed = [...scope.synths].some(([s, d]) => !isStandard(d) && (s === n || d.params.some(p => p.name === n)));
    if (isNamed && isStandard(scope.fx.get(n))) scope.fx.delete(n);
  }
}
/** トラックに書けるパラメータの名前。標準の音色の、名前を変えた引数は、同じ名前の音色や fx を自分で作っていれば入れない */
function collectParams({ synths, fx }: Scope, mine: Iterable<string>): Set<string> {
  const taken = new Set(mine);
  const params = new Set(PARAMS);
  for (const s of synths.values()) {
    const olds = getOldArgs(s.name, isStandard(s));
    for (const old of Object.keys(olds)) params.add(old);
    const renewed = Object.values(olds);
    for (const { name } of s.params)
      if (!renewed.includes(name) || !(synths.has(name) || fx.has(name) || taken.has(name))) params.add(name);
  }
  return params;
}

/** f の中の誤りを集める。owner は誤りのある定義やトラックで、前の版を引き継ぐ相手になる */
const makeAttempt =
  (errors: LangError[], failed: Set<string>): Attempt =>
  (owner, f) => {
    try {
      f();
    } catch (e) {
      if (!(e instanceof LangError)) throw e;
      e.owner = owner;
      if (!errors.some(x => x.from === e.from && x.message === e.message)) errors.push(e);
      if (owner) failed.add(owner);
    }
  };

interface Source {
  statements: Statement[];
  errors: LangError[];
  /** 前の版 */
  prev: { own: Own | null } | null | undefined;
  get: Getter;
  files: Files;
}
/** 一つのファイルの定義を調べ、その中で使える名前の表を作る。誤りのある定義は、前の版(prev)のものを使い続ける */
export function define({ statements, errors, prev, get, files }: Source): Defined {
  const failed = new Set(errors.flatMap(e => e.owner || []));
  const attempt = makeAttempt(errors, failed);
  const pickType = <T extends Statement['type']>(t: T) => filterByType(statements, t);
  const scope: Scope = {
    fns: new Map(BUILTIN.fns),
    synths: addOldNames(BUILTIN.synths, RENAMED.synth),
    fx: addOldNames(BUILTIN.fx, RENAMED.fx),
    broken: new Set(),
  };
  const own: Own = { fn: new Map(), synth: new Map(), fx: new Map() };
  const listLost = (kind: Kind) => [...failed].filter(f => f.startsWith(`${kind} `)).map(f => f.slice(kind.length + 1));

  const brought: Brought = new Map();
  const linked: Statement[] = [];
  meter.runWithin(ROOM, () => {
    for (const st of statements) {
      if (st.type !== 'import') {
        linked.push(st);
        continue;
      }
      const gives: Given[] = []; // 途中で誤りがあっても、そこまでに取り込んだものは使う
      const paths: string[] = [];
      attempt(null, () => {
        if (!meter.runWithin(ROOM, () => bring(st, { files, get, scope, brought, gives, paths })))
          throw new LangError('The files import too many names in all', st.pathFrom, st.pathTo);
      });
      linked.push({ ...st, gives, paths });
    }
  });

  // fn は順番に関係なく呼び合えるので、先に全部を登録してから中身を調べる
  const keep = <D>(name: string, mine: Map<string, D | Broken>, old: Map<string, D | Broken> | undefined) => {
    const def = old?.get(name) ?? { name, broken: true as const };
    mine.set(name, def);
    return def;
  };
  const was = prev?.own;
  for (const n of listLost('fn')) scope.fns.set(n, keep(n, own.fn, was?.fn));
  for (const st of pickType('fn')) scope.fns.set(st.name, defineFn(st, scope.fns));
  for (const st of pickType('fn')) attempt(`fn ${st.name}`, () => resolveBody(st, scope.fns));
  for (const st of pickType('fn')) {
    const def = scope.fns.get(st.name);
    if (failed.has(`fn ${st.name}`)) scope.fns.set(st.name, keep(st.name, own.fn, was?.fn));
    else if (def) own.fn.set(st.name, def);
  }

  for (const st of pickType('synth'))
    attempt(`synth ${st.name}`, () => {
      const def = defineSynth(st, scope.fns);
      own.synth.set(st.name, def);
      scope.synths.set(st.name, def);
    });
  for (const n of listLost('synth')) {
    const def = keep(n, own.synth, was?.synth);
    if (def.broken) {
      scope.synths.delete(n);
      scope.broken.add(`synth ${n}`);
    } else scope.synths.set(n, def);
  }

  const mineFx = [...pickType('fx').map(s => s.name), ...listLost('fx')];
  yieldNames(scope, mineFx);
  const params = collectParams(scope, mineFx);

  for (const st of filterByType(linked, 'import'))
    attempt(null, () => {
      for (const g of st.gives ?? [])
        if (g.kind === 'fx' && !own.fx.has(g.name))
          checkFxName({ name: g.name, from: g.from, to: g.to }, params, scope.synths);
    });
  for (const st of pickType('fx'))
    attempt(`fx ${st.name}`, () => {
      checkFxName({ name: st.name, from: st.nameFrom, to: st.nameTo }, params, scope.synths);
      const def = defineSynth(st, scope.fns);
      own.fx.set(st.name, def);
      scope.fx.set(st.name, def);
    });
  for (const n of listLost('fx')) scope.fx.set(n, keep(n, own.fx, was?.fx));
  for (const st of pickType('synth'))
    attempt(null, () => {
      const names: [string, number, number][] = [
        [st.name, st.nameFrom, st.nameTo],
        ...st.params.map((p): [string, number, number] => [p.name, p.from, p.to]),
      ];
      const hit = names.find(
        ([n]) =>
          (Object.hasOwn(RENAMED.fx, n) || (BUILTIN.fx.has(n) && !RENEWED.includes(n))) &&
          !pickType('fx').some(f => f.name === n),
      );
      if (hit) throw new LangError(`"${hit[0]}" is already a built-in fx`, hit[1], hit[2]);
    });
  return { ...scope, statements: linked, params, own, failed, attempt };
}

/** import が取り込む音色と fx を並べる。トラックの行を読む前に、自分で付けた名前を知るために使う */
export const makeLister =
  (modules: Modules, files: Files): ListBrought =>
  ({ path, names }) => {
    const picked = names && new Set(names.map(n => n.v));
    return findFiles(files, path).flatMap(p =>
      (['synth', 'fx'] as const).flatMap(kind =>
        [...(modules.get(p)?.own[kind] ?? [])]
          .filter(([name]) => !picked || picked.has(name))
          .map(([name, d]) => ({ kind, name, params: kind === 'synth' && !d.broken ? d.params.map(q => q.name) : [] })),
      ),
    );
  };

/** import が指すファイル。フォルダなら、中のファイルすべて */
export const findFiles = (files: Files, path: string): string[] =>
  files.has(path) ? [path] : [...files.keys()].filter(k => k.startsWith(`${path}/`)).sort();

const TABLE = { fn: 'fns', synth: 'synths', fx: 'fx' } as const;

const ROOM = 1 << 20; // import で取り込む名前の数。同じフォルダを何度も取り込めば、その分も数える
const DEEP = 100; // import の先でまた import する段数
const ALL_LETTERS = 1 << 20; // main のほかのファイルの、合わせた文字数の上限

interface Bringing {
  files: Files;
  get: Getter;
  scope: Scope;
  brought: Brought;
  gives: Given[];
  paths: string[];
}
/** import 一つを実行し、名前を scope に加える。取り込んだ名前は gives に、読んだファイルは paths に足す */
function bring(st: ImportSt, { files, get, scope, brought, gives, paths }: Bringing): void {
  const { path, pathFrom, pathTo } = st;
  if (path === 'main') throw new LangError('main is the file that plays, so it cannot be imported', pathFrom, pathTo);
  const found = findFiles(files, path);
  meter.spend(files.size / 8 + found.length);
  if (!found.length) throw new LangError(`There is no file "${path}"${suggest(path, files.keys())}`, pathFrom, pathTo);
  const mods = found.flatMap(p => {
    try {
      return get(p) ?? [];
    } catch (e) {
      if (e instanceof LangError) {
        e.from = pathFrom;
        e.to = pathTo;
      }
      throw e;
    }
  });
  paths.push(...found);
  const add = (m: Module, kind: Kind, name: string, at: At) => {
    const def = m.own[kind].get(name);
    if (!def) return;
    meter.spend();
    const key = `${kind} ${name}`;
    const was = brought.get(key);
    if (was && was.def !== def)
      throw new LangError(
        `"${name}" already comes from ${was.path}. Import only what you need, like import ${name} from ${m.path}`,
        at.from,
        at.to,
      );
    brought.set(key, { def, path: m.path });
    gives.push({ kind, name, path: m.path, ...at });
    const table = scope[TABLE[kind]] as Map<string, FnDef | Def | Broken>; // kind と def の種類はそろっている
    if (kind === 'synth' && def.broken) scope.broken.add(key);
    else table.set(name, def);
  };
  if (!st.names) {
    for (const m of mods)
      for (const kind of DEFS)
        for (const name of m.own[kind].keys()) add(m, kind, name, { from: pathFrom, to: pathTo });
    return;
  }
  // 名前ごとに全部のファイルを探すと、名前の数とファイルの数を掛けただけかかる。先に一度だけ、名前から引けるようにする
  const where = new Map(st.names.map((n): [string, [Module, Kind][]] => [n.v, []]));
  for (const m of mods)
    for (const kind of DEFS) {
      meter.spend(m.own[kind].size / 8);
      for (const name of m.own[kind].keys()) where.get(name)?.push([m, kind]);
    }
  for (const n of st.names) {
    const hits = where.get(n.v) ?? [];
    if (!hits.length) {
      const all = mods.flatMap(m => DEFS.flatMap(k => [...m.own[k].keys()]));
      throw new LangError(
        `${path} does not define "${n.v}"${suggest(n.v, all) || (all.length ? `. It has: ${all.join(' ')}` : '')}`,
        n.from,
        n.to,
      );
    }
    for (const [m, kind] of hits) add(m, kind, n.v, { from: n.from, to: n.to });
  }
}

const MEMO = new WeakMap<Files, Modules>();
const issueId = makeCounter(1);
/**
 * main 以外のファイルをすべて調べる。files は「場所 → 文字」の Map で、中身を書き換えずに使う(変わったら新しい Map を渡す)。
 * prev は前回の結果。誤りのある定義は、そこから引き継ぐ
 */
export function link(files: Files, prev: Modules | null = null): Modules {
  const hit = MEMO.get(files);
  if (hit && (!prev || prev.id === hit.id || prev.id === hit.after)) return hit;
  const made = new Modules();
  const open: string[] = [];
  const letters = new Meter();
  letters.fill(ALL_LETTERS);
  const get = (path: string): Module | undefined => {
    const known = made.get(path);
    if (known) return known;
    const src = files.get(path);
    if (src === undefined) return undefined;
    if (open.includes(path))
      throw new LangError(
        `The files import each other in a circle: ${[...open.slice(open.indexOf(path)), path].join(' → ')}`,
        0,
      );
    if (open.length >= DEEP) throw new LangError(`Files import each other more than ${DEEP} deep`, 0);
    open.push(path);
    const fits = letters.runWithin(Infinity, () => letters.spend(src.length));
    const { statements, errors } = parse(fits ? src : '');
    if (!fits) errors.push(new LangError('The files are too long in all', 0, 1));
    const mine: Statement[] = [];
    for (const s of statements)
      if (s.type === 'import' || s.type === 'synth' || s.type === 'fn' || s.type === 'fx') mine.push(s);
      else
        errors.push(
          new LangError(
            'Only main plays. This file can hold synth, fn, fx and import',
            s.from,
            'nameFrom' in s ? s.nameFrom + s.name.length : s.from + (s.type === 'set' ? s.key : s.type).length,
          ),
        );
    const m: Module = {
      path,
      src,
      errors,
      ...define({ statements: mine, errors, prev: prev?.get(path), get, files }),
    };
    for (const e of errors) e.file = path;
    errors.sort((a, b) => a.from - b.from);
    open.pop();
    made.set(path, m);
    return m;
  };
  meter.runWithin(ROOM, () => {
    for (const path of files.keys()) get(path);
  });
  for (const m of made.values()) pointOut(m.errors, made, m.path);
  made.id = issueId();
  made.after = prev?.id;
  MEMO.set(files, made);
  return made;
}
/** main だけのとき */
export const NONE: Files = new Map();

/** main から import をたどって届くファイル */
export function findReached(statements: Statement[], modules: Modules): Set<string> {
  const collectPaths = (list: Statement[]) =>
    new Set(filterByType(list, 'import').flatMap(s => s.paths?.filter(p => modules.has(p)) ?? []));
  const out = collectPaths(statements);
  for (const p of out) for (const q of collectPaths(modules.get(p)?.statements ?? [])) out.add(q); // 足したものも、この後で回ってくる
  return out;
}

/** 見つからなかった名前が、まだ取り込んでいないファイルにあれば、その場所を教える */
export function pointOut(errors: LangError[], modules: Modules, self: string | null = null): void {
  if (modules.size)
    for (const e of errors) {
      const { missing } = e;
      if (!missing) continue;
      const { name, kinds } = missing;
      const m = [...modules.values()].find(x => x.path !== self && kinds.some(k => x.own[k].has(name)));
      if (m) e.message = `"${name}" is in ${m.path}. To use it here, add the line: import ${m.path}`;
    }
}
