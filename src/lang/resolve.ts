// synth・fn・fx の本体の名前解決。呼び出しを定義に結び付け、引数の数と再帰を調べる。
//
// 決まりごと
//   self … いま書いている fn(または synth、fx)の、1 サンプル前の結果。最初は 0
//   状態 … self・prev・delay の記憶は、呼び出した箇所ごとに別々に持つ
//   再帰 … 禁止。記憶の大きさが、音を鳴らす前に決まらなくなるため

import { makeCounter } from '../core/counter.ts';
import { parts } from '../core/meter.ts';
import { type Part, PART_NAMES, PARTS } from '../dsp/parts.ts';
import type { Body, Expr } from '../dsp/protocol.ts';
import { findPart } from './names.ts';
import { LangError, suggest } from './parser.ts';
import type { DefSt, Param, RawCall, RawExpr } from './syntax.ts';

/** 書いてはあるが、誤りがあって使えない定義 */
export interface Broken {
  name: string;
  broken: true;
}
/** fn の定義。home は、その fn を書いたファイルで使える部品の表。本体の中の名前は、呼んだ側ではなくこちらで探す */
export interface FnDef {
  name: string;
  params: Param[];
  raw: RawExpr;
  home: Fns;
  broken?: undefined;
}
export type Fns = Map<string, FnDef | Broken>;

export const digest = (s: string): string =>
  s
    .split('')
    .reduce((h, c) => (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0, 5381)
    .toString(36);

/** どこでも使える名前。freq と vel は発音ごとに決まるので fx にはなく、in は fx にしかない */
const AMBIENT = ['freq', 'vel', 't', 'sr', 'pi', 'bar', 'beat', 'pos'];
const MAX_NODES = 1500;
const DEEP = 100; // fn が fn を呼ぶ段数

/** いま見えている名前。own はそのうち、自分で付けた名前 */
type Scope = Set<string> & { own: Set<string> };
const makeScope = (names: Iterable<string>, own: Iterable<string>): Scope =>
  Object.assign(new Set(names), { own: new Set(own) });

const isAmbient = (scope: Scope, name: string) => !scope.own.has(name);

export const defineFn = (st: DefSt, home: Fns): FnDef => ({ name: st.name, params: st.params, raw: st.body, home });

/** 自分の 1 つ前の結果(self)を使う式か。呼んだ fn の本体の self は、その fn のもの */
const feeds = (e: Expr): boolean =>
  e.op === 'let'
    ? e.binds.some(b => feeds(b.expr)) || feeds(e.body)
    : e.op === 'var'
      ? e.v === 'self'
      : 'args' in e && e.args.some(feeds);

/** 名前をすべて解決した本体を返す */
export function resolveBody(
  st: Pick<DefSt, 'type' | 'name' | 'nameFrom' | 'nameTo' | 'params' | 'body'>,
  table: Fns,
): Body {
  const countNode = makeCounter(1);
  const tick = (from: number, to: number) => {
    if (countNode() > MAX_NODES)
      throw new LangError(
        `The expression is too large (over ${MAX_NODES} parts once functions are expanded)`,
        from,
        to,
      );
    if (parts.dry) throw new LangError('The sounds, fx and functions are too large in all', from, to);
    parts.spend();
  };

  const expandBody = (raw: RawExpr, params: Param[], stack: FnDef[], fns: Fns): Body => {
    const check = (name: string, from: number, to: number) => {
      if (name === 'self')
        throw new LangError('"self" means the result one sample ago, so it cannot be used as a name', from, to);
    };
    for (const p of params) check(p.name, p.from, p.to);

    const walk = (e: RawExpr, scope: Scope): Expr => {
      switch (e.op) {
        case 'num':
          return e;
        case 'let': {
          const inner = makeScope(scope, scope.own);
          const binds: { name: string; expr: Expr }[] = [];
          for (const b of e.binds) {
            check(b.name, b.from, b.to);
            binds.push({ name: b.name, expr: walk(b.expr, inner) });
            inner.add(b.name);
            inner.own.add(b.name);
          }
          return { op: 'let', binds, body: walk(e.body, inner) };
        }
        case 'name':
          if (e.v === 'self') return { op: 'var', v: 'self' };
          if (st.type === 'fx' && isAmbient(scope, e.v) && (e.v === 'freq' || e.v === 'vel'))
            throw new LangError(
              `${e.v} does not work inside fx, because fx apply to the whole track rather than to one note`,
              e.from,
              e.to,
            );
          if (scope.has(e.v)) return { op: 'var', v: e.v };
          if (e.v === 'in')
            throw new LangError('"in" only works in the body of an fx. Pass it to a fn as an argument', e.from, e.to);
          if (!fns.has(e.v) && !findPart(e.v))
            throw new LangError(
              `"${e.v}" is not defined${suggest(e.v, [...scope, 'self', ...fns.keys(), ...PART_NAMES])}`,
              e.from,
              e.to,
              { name: e.v, kinds: ['fn'] },
            );
          return resolveCall({ ...e, op: 'call', args: [] }, scope);
        case 'call':
          return resolveCall(e, scope);
        default:
          tick(st.nameFrom, st.nameTo);
          return { op: e.op, args: e.args.map(a => walk(a, scope)) };
      }
    };

    const resolveCall = (e: RawCall, scope: Scope): Expr => {
      tick(e.from, e.to);
      const fn = fns.get(e.v);
      const name = fn ? null : findPart(e.v);
      if (!fn && !name)
        throw new LangError(`No function named "${e.v}"${suggest(e.v, [...fns.keys(), ...PART_NAMES])}`, e.from, e.to, {
          name: e.v,
          kinds: ['fn'],
        });
      if (fn?.broken)
        throw new LangError(`The definition of "${e.v}" has an error, so it cannot be used`, e.from, e.to);
      if (fn && stack.includes(fn))
        throw new LangError(
          stack[stack.length - 1] === fn
            ? `"${e.v}" cannot call itself. For the result one sample ago, write self`
            : `"${e.v}" is called in a loop: ${[...stack.slice(stack.indexOf(fn)).map(f => f.name), e.v].join(' → ')}`,
          e.from,
          e.to,
        );
      if (stack.length > DEEP) throw new LangError(`Functions call each other more than ${DEEP} deep`, e.from, e.to);
      const list: Part['params'] = fn ? fn.params.map(p => [p.name, p.value] as const) : name ? PARTS[name].params : [];
      const sig = `${e.v}(${list.map(([n, d]) => (d === undefined ? n : `${n}=${d}`)).join(', ')})`;
      if (e.args.length > list.length)
        throw new LangError(`${e.v} takes at most ${list.length} arguments: ${sig}`, e.from, e.to);
      const args = list.map(([n, d], i): Expr => {
        if (i < e.args.length) return walk(e.args[i], scope);
        if (d === undefined) throw new LangError(`${e.v} is missing "${n}": ${sig}`, e.from, e.to);
        return { op: 'num', v: d };
      });
      if (name) {
        const part = PARTS[name];
        if (part.note && st.type === 'fx')
          throw new LangError(
            `${e.v} does not work inside fx, because it runs from the moment a note starts`,
            e.from,
            e.to,
          );
        for (const n of part.constant ?? [])
          if (args[list.findIndex(p => p[0] === n)].op !== 'num')
            throw new LangError(
              `"${n}" of ${e.v} must be a plain number, because it sets how much memory to reserve`,
              e.from,
              e.to,
            );
        return { op: name, args };
      }
      if (!fn) throw new Error(`Unresolved function: ${e.v}`);
      // 誤りの位置は呼び出し元の行ではなく、fn の定義の行を指す。ただし、別のファイルや標準の部品の中なら、呼んだ所を指す
      try {
        return {
          op: 'user',
          name: e.v,
          params: fn.params.map(p => p.name),
          args,
          ...expandBody(fn.raw, fn.params, [...stack, fn], fn.home),
        };
      } catch (x) {
        if (x instanceof LangError && fn.home !== fns) {
          x.from = e.from;
          x.to = e.to;
        }
        throw x;
      }
    };

    const names = params.map(p => p.name);
    const scope = makeScope([...AMBIENT, ...(st.type === 'fx' && !stack.length ? ['in'] : []), ...names], names);
    const out = walk(raw, scope);
    return { feeds: feeds(out), body: out };
  };
  const self = st.type === 'fn' ? table.get(st.name) : undefined;
  return expandBody(st.body, st.params, self && !self.broken ? [self] : [], table);
}
