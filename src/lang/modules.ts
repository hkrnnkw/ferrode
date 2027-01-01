// ファイルと import。音色・fx・部品をファイルごとに分け、名前の届く範囲もファイルごとに持つ。
//
// 決まりごと
//   main 以外のファイルに書けるのは synth・fn・fx と import だけ。音の並びと設定は main に書く
//   場所はいつも、いちばん上から書く(synths/lead)。フォルダの名前を書けば、中のファイルすべて
//   取り込むのは、そのファイルが自分で定義した名前だけ。ほかから取り込んだ名前は、また貸ししない
//   同じ名前を自分でも定義していれば、自分のものを使う

import { parse, LangError, STAGES, suggest } from './parser.ts';
import { PRELUDE } from './prelude.ts';
import { defineFn, resolveBody, digest } from './resolve.ts';

/** どの音色にも使えるパラメータ */
export const PARAMS = ['gain', 'pan', 'len', 'lpf', 'res', 'hpf', 'drive', 'crush', 'room', 'echo', 'glide'];
export const DEFS = ['synth', 'fn', 'fx'];

/** 音色と fx は同じ定義の形をしている。違いは in を読むか、freq を読むかだけ */
export function defineSynth(st, fns) {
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
  const params = st.params.map(({ name, value }) => ({ name, value }));
  const body = resolveBody(st, fns);
  return { name: st.name, id: `${st.name}:${digest(JSON.stringify([params, body]))}`, params, body };
}

/** 「| 名前」が何を指すかあいまいにならないようにする */
function checkFxName({ name, from, to }, params, synths) {
  if (params.has(name)) throw new LangError(`"${name}" is already a sound argument, so it cannot name an fx`, from, to);
  if (synths.has(name)) throw new LangError(`"${name}" is already a sound, so it cannot name an fx`, from, to);
}

export const BUILTIN = (() => {
  const { statements, errors } = parse(PRELUDE);
  if (errors.length) throw errors[0];
  const fns = new Map();
  const of = t => statements.filter(s => s.type === t);
  for (const s of of('fn')) fns.set(s.name, defineFn(s, fns));
  return {
    fns,
    fx: new Map(of('fx').map(s => [s.name, defineSynth(s, fns)])),
    synths: new Map(of('synth').map(s => [s.name, defineSynth(s, fns)])),
  };
})();

const TABLE = { fn: 'fns', synth: 'synths', fx: 'fx' };

/** f の中の誤りを集める。owner は誤りのある定義やトラックで、前の版を引き継ぐ相手になる */
export const attempts = (errors, failed) => (owner, f) => {
  try {
    f();
  } catch (e) {
    if (!(e instanceof LangError)) throw e;
    e.owner = owner;
    if (!errors.some(x => x.from === e.from && x.message === e.message)) errors.push(e);
    if (owner) failed.add(owner);
  }
};

/**
 * 一つのファイルの定義を調べ、その中で使える名前の表を作る。誤りのある定義は、前の版(prev)のものを使い続ける。
 * @returns fns・synths・fx は使える名前すべて(標準のもの、取り込んだもの、自分のもの)。own は自分のものだけ。
 *   broken は、書いてはあるが使えない音色
 */
export function define({ statements, errors, prev, get, files }) {
  const failed = new Set(errors.map(e => e.owner).filter(Boolean));
  const attempt = attempts(errors, failed);
  const of = t => statements.filter(s => s.type === t);
  const scope = {
    fns: new Map(BUILTIN.fns),
    synths: new Map(BUILTIN.synths),
    fx: new Map(BUILTIN.fx),
    broken: new Set(),
  };
  const own = { fn: new Map(), synth: new Map(), fx: new Map() };
  const lost = kind => [...failed].filter(f => f.startsWith(`${kind} `)).map(f => f.slice(kind.length + 1));

  const brought = new Map();
  for (const st of of('import')) {
    st.gives = [];
    attempt(null, () => bring(st, { files, get, scope, brought }));
  }

  // fn は順番に関係なく呼び合えるので、先に全部を登録してから中身を調べる
  const keep = (kind, name) => {
    const def = prev?.own?.[kind].get(name) ?? { name, broken: true };
    own[kind].set(name, def);
    return def;
  };
  for (const n of lost('fn')) scope.fns.set(n, keep('fn', n));
  for (const st of of('fn')) scope.fns.set(st.name, defineFn(st, scope.fns));
  for (const st of of('fn')) attempt(`fn ${st.name}`, () => resolveBody(st, scope.fns));
  for (const st of of('fn'))
    if (failed.has(`fn ${st.name}`)) scope.fns.set(st.name, keep('fn', st.name));
    else own.fn.set(st.name, scope.fns.get(st.name));

  for (const st of of('synth'))
    attempt(`synth ${st.name}`, () => {
      const def = defineSynth(st, scope.fns);
      own.synth.set(st.name, def);
      scope.synths.set(st.name, def);
    });
  for (const n of lost('synth')) {
    const def = keep('synth', n);
    if (def.broken) {
      scope.synths.delete(n);
      scope.broken.add(`synth ${n}`);
    } else scope.synths.set(n, def);
  }

  const params = new Set(PARAMS);
  for (const s of scope.synths.values()) for (const p of s.params) params.add(p.name);

  for (const st of of('import'))
    attempt(null, () => {
      for (const g of st.gives)
        if (g.kind === 'fx' && !own.fx.has(g.name))
          checkFxName({ name: g.name, from: g.from, to: g.to }, params, scope.synths);
    });
  for (const st of of('fx'))
    attempt(`fx ${st.name}`, () => {
      checkFxName({ name: st.name, from: st.nameFrom, to: st.nameTo }, params, scope.synths);
      const def = defineSynth(st, scope.fns);
      own.fx.set(st.name, def);
      scope.fx.set(st.name, def);
    });
  for (const n of lost('fx')) scope.fx.set(n, keep('fx', n));
  for (const st of of('synth'))
    attempt(null, () => {
      const hit = [[st.name, st.nameFrom, st.nameTo], ...st.params.map(p => [p.name, p.from, p.to])].find(
        ([n]) => BUILTIN.fx.has(n) && !of('fx').some(f => f.name === n),
      );
      if (hit) throw new LangError(`"${hit[0]}" is already a built-in fx`, hit[1], hit[2]);
    });
  return { ...scope, params, own, failed, attempt };
}

/** import が指すファイル。フォルダなら、中のファイルすべて */
export const filesAt = (files, path) =>
  files.has(path) ? [path] : [...files.keys()].filter(k => k.startsWith(`${path}/`)).sort();

/** import 一つを実行し、名前を scope に加える */
function bring(st, { files, get, scope, brought }) {
  const { path, pathFrom, pathTo } = st;
  st.paths = [];
  if (path === 'main') throw new LangError('main is the file that plays, so it cannot be imported', pathFrom, pathTo);
  const found = filesAt(files, path);
  if (!found.length) throw new LangError(`There is no file "${path}"${suggest(path, files.keys())}`, pathFrom, pathTo);
  const mods = found.map(p => {
    try {
      return get(p);
    } catch (e) {
      if (e instanceof LangError) {
        e.from = pathFrom;
        e.to = pathTo;
      }
      throw e;
    }
  });
  st.paths = found;
  const add = (m, kind, name, at) => {
    const def = m.own[kind].get(name);
    const key = `${kind} ${name}`;
    const was = brought.get(key);
    if (was && was.def !== def)
      throw new LangError(
        `"${name}" already comes from ${was.path}. Import only what you need, like import ${name} from ${m.path}`,
        at.from,
        at.to,
      );
    brought.set(key, { def, path: m.path });
    st.gives.push({ kind, name, path: m.path, ...at });
    if (kind === 'synth' && def.broken) scope.broken.add(key);
    else scope[TABLE[kind]].set(name, def);
  };
  if (!st.names) {
    for (const m of mods)
      for (const kind of DEFS)
        for (const name of m.own[kind].keys()) add(m, kind, name, { from: pathFrom, to: pathTo });
    return;
  }
  for (const n of st.names) {
    const hits = mods.flatMap(m => DEFS.filter(kind => m.own[kind].has(n.v)).map(kind => [m, kind]));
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

const MEMO = new WeakMap();
let count = 0;
/**
 * main 以外のファイルをすべて調べる。files は「場所 → 文字」の Map で、中身を書き換えずに使う(変わったら新しい Map を渡す)。
 * prev は前回の結果。誤りのある定義は、そこから引き継ぐ
 */
export function link(files, prev = null) {
  const hit = MEMO.get(files);
  if (hit && (!prev || prev.id === hit.id || prev.id === hit.after)) return hit;
  const made = new Map();
  const open = [];
  const get = path => {
    if (made.has(path)) return made.get(path);
    if (open.includes(path))
      throw new LangError(
        `The files import each other in a circle: ${[...open.slice(open.indexOf(path)), path].join(' → ')}`,
        0,
      );
    open.push(path);
    const src = files.get(path);
    const { statements, errors } = parse(src);
    const mine = statements.filter(s => s.type === 'import' || DEFS.includes(s.type));
    for (const s of statements)
      if (!mine.includes(s))
        errors.push(
          new LangError(
            'Only main plays. This file can hold synth, fn, fx and import',
            s.from,
            s.nameFrom === undefined ? s.from + (s.key ?? s.type).length : s.nameFrom + s.name.length,
          ),
        );
    const m = {
      path,
      src,
      statements: mine,
      errors,
      ...define({ statements: mine, errors, prev: prev?.get(path), get, files }),
    };
    for (const e of errors) e.file = path;
    errors.sort((a, b) => a.from - b.from);
    open.pop();
    made.set(path, m);
    return m;
  };
  for (const path of files.keys()) get(path);
  for (const m of made.values()) pointOut(m.errors, made, m.path);
  made.id = ++count;
  made.after = prev?.id;
  MEMO.set(files, made);
  return made;
}
/** main だけのとき */
export const NONE = new Map();

/** main から import をたどって届くファイル */
export function reached(statements, modules, out = new Set()) {
  for (const s of statements)
    for (const p of s.paths ?? [])
      if (!out.has(p) && modules.has(p)) {
        out.add(p);
        reached(modules.get(p).statements, modules, out);
      }
  return out;
}

/** 見つからなかった名前が、まだ取り込んでいないファイルにあれば、その場所を教える */
export function pointOut(errors, modules, self = null) {
  if (modules.size)
    for (const e of errors) {
      const name = /^(?:No (?:transform, sound, fx or parameter|sound|function) named )?"(.+?)"/.exec(e.message)?.[1];
      if (!name || !/^No |is not defined/.test(e.message)) continue;
      const fns = /function|not defined/.test(e.message);
      const m = [...modules.values()].find(
        x => x.path !== self && (fns ? ['fn'] : ['synth', 'fx']).some(k => x.own[k].has(name)),
      );
      if (m) e.message = `"${name}" is in ${m.path}. To use it here, add the line: import ${m.path}`;
    }
}
