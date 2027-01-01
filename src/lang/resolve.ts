// synth・fn・fx の本体の名前解決。呼び出しを定義に結び付け、引数の数と再帰を調べる。
//
// 決まりごと
//   self … いま書いている fn(または synth、fx)の、1 サンプル前の結果。最初は 0
//   状態 … self・mem・delay の記憶は、呼び出した箇所ごとに別々に持つ
//   再帰 … 禁止。記憶の大きさが、音を鳴らす前に決まらなくなるため

import { FUNCS } from '../dsp/synth.ts';
import { LangError, suggest } from './parser.ts';

export const digest = s => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

/** どこでも使える名前。freq と vel は発音ごとに決まるので fx にはなく、in は fx にしかない */
const AMBIENT = ['freq', 'vel', 't', 'sr', 'pi', 'bar', 'beat', 'pos'];
const MAX_NODES = 1500;

const ambient = (scope, name) => !scope.own.has(name);

/** home は、その fn を書いたファイルで使える部品の表。本体の中の名前は、呼んだ側ではなくこちらで探す */
export const defineFn = (st, home) => ({ name: st.name, params: st.params, raw: st.body, home });

/** @returns {{ feeds: boolean, body: object }} 名前がすべて解決された本体 */
export function resolveBody(st, table) {
  let nodes = 0;
  const tick = (from, to) => {
    if (++nodes > MAX_NODES)
      throw new LangError(
        `The expression is too large (over ${MAX_NODES} parts once functions are expanded)`,
        from,
        to,
      );
  };

  const body = (raw, params, stack, fns) => {
    let feeds = false;
    const check = (name, from, to) => {
      if (name === 'self')
        throw new LangError('"self" means the result one sample ago, so it cannot be used as a name', from, to);
    };
    for (const p of params) check(p.name, p.from, p.to);

    const walk = (e, scope) => {
      switch (e.op) {
        case 'num':
          return e;
        case 'let': {
          const inner = new Set(scope);
          const binds = [];
          inner.own = new Set(scope.own);
          for (const b of e.binds) {
            check(b.name, b.from, b.to);
            binds.push({ name: b.name, expr: walk(b.expr, inner) });
            inner.add(b.name);
            inner.own.add(b.name);
          }
          return { op: 'let', binds, body: walk(e.body, inner) };
        }
        case 'name':
          if (e.v === 'self') {
            feeds = true;
            return { op: 'var', v: 'self' };
          }
          if (st.type === 'fx' && ambient(scope, e.v) && (e.v === 'freq' || e.v === 'vel'))
            throw new LangError(
              `${e.v} does not work inside fx, because fx apply to the whole track rather than to one note`,
              e.from,
              e.to,
            );
          if (scope.has(e.v)) return { op: 'var', v: e.v };
          if (e.v === 'in')
            throw new LangError('"in" only works in the body of an fx. Pass it to a fn as an argument', e.from, e.to);
          if (!fns.has(e.v) && !Object.hasOwn(FUNCS, e.v))
            throw new LangError(
              `"${e.v}" is not defined${suggest(e.v, [...scope, 'self', ...fns.keys(), ...Object.keys(FUNCS)])}`,
              e.from,
              e.to,
            );
          return call({ ...e, args: [] }, scope);
        case 'call':
          return call(e, scope);
        default:
          tick(st.nameFrom, st.nameTo);
          return { op: e.op, args: e.args.map(a => walk(a, scope)) };
      }
    };

    const call = (e, scope) => {
      tick(e.from, e.to);
      const fn = fns.get(e.v);
      const part = !fn && Object.hasOwn(FUNCS, e.v) ? FUNCS[e.v] : null;
      if (!fn && !part)
        throw new LangError(
          `No function named "${e.v}"${suggest(e.v, [...fns.keys(), ...Object.keys(FUNCS)])}`,
          e.from,
          e.to,
        );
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
      const list = fn ? fn.params.map(p => [p.name, p.value]) : part.params;
      const sig = `${e.v}(${list.map(([n, d]) => (d === undefined ? n : `${n}=${d}`)).join(', ')})`;
      if (e.args.length > list.length)
        throw new LangError(`${e.v} takes at most ${list.length} arguments: ${sig}`, e.from, e.to);
      const args = list.map(([n, d], i) => {
        if (i < e.args.length) return walk(e.args[i], scope);
        if (d === undefined) throw new LangError(`${e.v} is missing "${n}": ${sig}`, e.from, e.to);
        return { op: 'num', v: d };
      });
      if (!fn) {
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
        return { op: e.v, args };
      }
      // 誤りの位置は呼び出し元の行ではなく、fn の定義の行を指す。ただし、別のファイルや標準の部品の中なら、呼んだ所を指す
      try {
        return {
          op: 'user',
          name: e.v,
          params: fn.params.map(p => p.name),
          args,
          ...body(fn.raw, fn.params, [...stack, fn], fn.home),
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
    const scope = new Set([...AMBIENT, ...(st.type === 'fx' && !stack.length ? ['in'] : []), ...names]);
    scope.own = new Set(names);
    const out = walk(raw, scope);
    return { feeds, body: out };
  };
  return body(st.body, st.params, st.type === 'fn' ? [table.get(st.name)] : [], table);
}
