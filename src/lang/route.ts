// トラックの音の通り道: fx・send・to・level・duck・tilt

import type { Fraction } from '../core/fraction.ts';
import type { Amount } from '../core/pattern.ts';
import { type BuildCx, build } from './build.ts';
import { type Scope, BUILTIN, defineSynth } from './modules.ts';
import type { Def } from '../dsp/protocol.ts';
import { getArgName } from './names.ts';
import type { Broken } from './resolve.ts';
import { LangError, parse, ROUTES, STAGES, suggest } from './parser.ts';
import type { Fx, Link, Program, Route, Track } from './program.ts';
import type { DefSt, Node, Seq, Stack, Stage, Word } from './syntax.ts';

/** トラックを組み立てるときに見るもの。曲全体で同じもの */
export interface SharedCx extends Pick<Scope, 'broken' | 'synths' | 'fx'> {
  params: Set<string>;
  trackNames: Set<string>;
  buses: Set<string>;
}
/** いま組み立てているトラックのもの。route は、読み進めながら書き込む */
export interface TrackCx extends SharedCx, BuildCx {
  name: string;
  route: Route;
}

/** tilt の中身。暗い側は低い音だけを残し、明るい側は低音を絞って高い音を持ち上げる。明るさだけが変わるように、音量は元の音に合わせ続ける */
export const TILT = defineSynth(
  parse(
    'fx tilter(amount=0) = low = max(0, 0 - amount); high = max(0, amount); x = in | lpf(18000 * pow(2, 0 - low*5)) | hpf(15 * pow(2, high*4)); y = x + (x - prev(x))*high*4; y * min(16, (smooth(abs(mono(in)), 0.12) + 0.0001) / (smooth(abs(mono(y)), 0.12) + 0.0001))',
  ).statements[0] as DefSt,
  BUILTIN.fns,
);

/** 時刻 t に、tilt が明るい側へ寄せる量 */
export const sumTiltAt = (route: Route, t: Fraction): number =>
  route.fx.reduce((a, { def, params: { amount } }) => {
    if (def !== TILT) return a;
    return a + (typeof amount === 'number' ? amount : (amount.queryAt(t)[0]?.v ?? 0));
  }, 0);

/** トラック全体にかかる値。動かないなら数、動くならパターン */
function buildControl(node: Node, cx: BuildCx): Amount {
  const only = node.k === 'seq' && node.items.length === 1 ? node.items[0].node : node;
  return only.k === 'num' ? only.v : build(node, 'num', cx);
}

/** 「| fx の名前 混ぜる量 引数=値」を、その fx の使い方ひとつにする。key は、書き換えても同じ fx だと分かるための名前 */
function useFx(st: Stage, def: Def | Broken, cx: TrackCx): Fx {
  const { name } = st;
  const blend = st.args[0] as Seq | Stack | undefined;
  if (def.broken)
    throw new LangError(`The definition of fx "${name}" has an error, so it cannot be used`, st.from, st.nameTo);
  const params: Fx['params'] = Object.fromEntries(def.params.map(p => [p.name, p.value]));
  for (const a of st.named) {
    const own = getArgName(def, a.name);
    if (!Object.hasOwn(params, own))
      throw new LangError(
        `fx "${name}" has no argument ${a.name}${suggest(a.name, Object.keys(params)) || (def.params.length ? `. Available: ${Object.keys(params).join(' ')}` : '')}`,
        a.from,
        a.to,
      );
    params[own] = buildControl(a.node, cx);
  }
  const n = cx.route.fx.filter(f => f.def.name === def.name).length;
  return { key: `${def.name}#${n}`, def, mix: blend?.items.length ? buildControl(blend, cx) : 1, params };
}

/** fx・send・to・level・duck。音の並びではなく、トラックの通り道を変える。当てはまらなければ false */
export function applyRoute(st: Stage, cx: TrackCx, top: boolean): boolean {
  const { name } = st;
  const args = st.args as Node[]; // どれも ( ) の中に変換を書かない
  const { route } = cx;
  const fx = !Object.hasOwn(STAGES, name) && !cx.params.has(name) ? cx.fx.get(name) : undefined;
  if (!fx && !ROUTES.includes(name)) return false;
  if (!top) throw new LangError(`${name} only works directly on a track`, st.from, st.to);
  const getTarget = (a: Word) => {
    if (!cx.trackNames.has(a.v))
      throw new LangError(`No track named "${a.v}"${suggest(a.v, cx.trackNames)}`, a.from, a.to);
    return a.v;
  };
  const getBus = (a: Word) => {
    if (!cx.buses.has(getTarget(a)))
      throw new LangError(`"${a.v}" is not a bus. Make one with ${a.v}: in | …`, a.from, a.to);
    if (a.v === cx.name) throw new LangError('A track cannot send to itself', a.from, a.to);
    return a.v;
  };
  if (fx) route.fx.push(useFx(st, fx, cx));
  else if (name === 'tilt')
    route.fx.push({
      key: `tilt#${route.fx.filter(f => f.def === TILT).length}`,
      def: TILT,
      mix: 1,
      params: { amount: buildControl(args[0], cx) },
    });
  else if (name === 'send') {
    const at = args[0] as Word;
    const to = getBus(at);
    const amount = args[1] as Seq | Stack | undefined;
    if (route.sends.some(s => s.to === to)) throw new LangError(`Already sending to ${to}`, st.from, st.to);
    route.sends.push({ to, amount: amount?.items.length ? buildControl(amount, cx) : 1, at });
  } else if (name === 'to') route.to = { to: getBus(args[0] as Word), at: args[0] as Word };
  else if (name === 'level') route.level = buildControl(args[0], cx);
  else {
    const by = args[0] as Word;
    const [depth = 0.8, time = 0.3] = args.slice(1).map(a => {
      if (a.k !== 'num')
        throw new LangError('The depth and time of duck must be numbers', a.from ?? st.from, a.to ?? st.to);
      return a.v;
    });
    if (cx.buses.has(getTarget(by))) throw new LangError('duck needs a track that plays sound', by.from, by.to);
    route.duck = {
      by: by.v,
      depth: Math.min(1, Math.max(0, depth)),
      time: Math.max(0.01, time),
    };
  }
  return true;
}

/** 送り元が送り先より前に来るよう並べる。輪になっていたら、その送りを外して知らせる */
export function sortRoutes(pg: Program): void {
  const done = new Set<string>();
  const order: string[] = [];
  const errors: LangError[] = [];
  /** t の送りを順に返す。drop は、その送りを外す */
  const listLinks = function* (t: Track): Generator<{ link: Link; drop: () => void }> {
    const { to } = t.route;
    if (to)
      yield {
        link: to,
        drop: () => {
          t.route = { ...t.route, to: null };
        },
      };
    for (const s of t.route.sends)
      yield {
        link: s,
        drop: () => {
          t.route = { ...t.route, sends: t.route.sends.filter(x => x !== s) };
        },
      };
  };
  // バスは何千本でもつなげられるので、再帰ではなく、たどっている途中のものを path に積む
  const path: { name: string; links: ReturnType<typeof listLinks> }[] = [];
  const depth = new Map<string, number>(); // path の中の位置
  const enter = (t: Track) => {
    if (done.has(t.name)) return;
    depth.set(t.name, path.length);
    path.push({ name: t.name, links: listLinks(t) });
  };
  for (const t of pg.tracks.values()) {
    enter(t);
    while (path.length) {
      const { name, links } = path[path.length - 1];
      const step = links.next();
      if (step.done) {
        path.pop();
        depth.delete(name);
        done.add(name);
        order.push(name);
        continue;
      }
      const { link, drop } = step.value;
      const next = pg.tracks.get(link.to);
      if (!next) continue;
      const loop = depth.get(link.to);
      if (loop === undefined) {
        enter(next);
        continue;
      }
      drop();
      errors.push(
        new LangError(
          `The buses feed each other in a loop: ${[...path.slice(loop).map(p => p.name), link.to].join(' → ')}`,
          link.at.from,
          link.at.to,
        ),
      );
    }
  }
  pg.order = order.reverse();
  if (errors.length) throw errors[0];
}
