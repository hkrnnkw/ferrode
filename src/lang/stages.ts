// 「| 名前 引数」の変換を、パターンにかける

import { counter } from '../core/counter.ts';
import { type Fraction, F } from '../core/fraction.ts';
import * as P from '../core/pattern.ts';
import type { Def } from '../dsp/protocol.ts';
import { type Tone, brokenSynth, build } from './build.ts';
import { LangError, STAGES, suggest } from './parser.ts';
import { digest } from './resolve.ts';
import { type TrackCx, applyRoute } from './route.ts';
import { parseScale } from './scales.ts';
import type { Chain, Node, OtherPart, Seq, Stack, Stage, Word } from './syntax.ts';

type Notes = P.Pattern<Tone>;
type Values = P.Pattern<number>;

/** 乱数の種。名前から決めるので、同じトラックは何度書き直しても同じ乱数になる */
export const seedOf = (s: string): number => parseInt(digest(s), 36) % 1000003;

/** arp が並べ替えに使う、おおよその高さ。音階の度数は 2 半音とみなす */
const pitchOf = (c: Tone) => (c.note ?? 60) + (c.deg ?? 0) * 2 + (c.semi ?? 0) + 12 * (c.oct ?? 0);

/** 音の始まりで引数を調べて f を適用する。引数が和音なら音も和音になる */
const withValue = (p: Notes, arg: Values, f: (c: Tone, v: number) => Tone): Notes =>
  new P.Pattern(
    (b, e) =>
      p.query(b, e).flatMap(ev => {
        const vs = arg.at(ev.w ? ev.w.b : ev.b);
        return vs.map(x => ({ ...ev, v: f(ev.v, x.v), loc: [...ev.loc, ...x.loc] }));
      }),
    p.steps,
  );

/** 音の長さにわたる引数の動きを、鳴らす直前に調べるよう覚えておく */
const withParam = (p: Notes, name: string, arg: Values): Notes =>
  p.map((c, ev) => (ev.w ? { ...c, p: { ...c.p, [name]: { arg, b: ev.w.b, e: ev.w.e } } } : c));

/** 音を切り取ったら、引数の動きも同じ所だけを読む */
const cutParams = (c: Tone, f: Fraction, t: Fraction): Tone =>
  c.p
    ? {
        ...c,
        p: Object.fromEntries(
          Object.entries(c.p).map(([k, { arg, b, e }]) => [
            k,
            { arg, b: b.add(e.sub(b).mul(f)), e: b.add(e.sub(b).mul(t)) },
          ]),
        ),
      }
    : c;

/** 音を別の場所で打ち直すときに、引数の動きもそこから読む */
const moveParams = (c: Tone, b: Fraction, e: Fraction): Tone =>
  c.p ? { ...c, p: Object.fromEntries(Object.entries(c.p).map(([k, { arg }]) => [k, { arg, b, e }])) } : c;

/** src に stages を順にかける。top は、トラックに直接書いてあるか(every などの ( ) の中ではないか) */
export function applyStages(src: Notes, stages: Stage[], cx: TrackCx, top: boolean): Notes {
  return stages.reduce((p, st) => {
    if (applyRoute(st, cx, top)) return p;
    if (cx.buses.has(cx.name))
      throw new LangError(
        `A bus (a track that starts with in) only takes fx, level, duck, send and to${suggest(st.name, cx.fx.keys())}`,
        st.from,
        st.nameTo,
      );
    const q = applyStage(p, st, cx);
    return q.steps === p.steps || st.name === 'beat' ? q : new P.Pattern(q.query, p.steps);
  }, src);
}

/** 名前は、変換・パラメーター・音色の順に探す */
function applyStage(src: Notes, st: Stage, cx: TrackCx): Notes {
  const { name } = st;
  if (Object.hasOwn(STAGES, name)) return transform(src, st, cx);
  if (cx.params.has(name)) return setParam(src, st, cx);
  const def = cx.synths.get(name);
  if (def) return useSynth(src, def, st, cx);
  brokenSynth({ v: name, from: st.from, to: st.nameTo }, cx);
  throw new LangError(
    `No transform, sound, fx or parameter named "${name}"${suggest(name, [...Object.keys(STAGES), ...cx.params, ...cx.synths.keys(), ...cx.fx.keys()])}`,
    st.from,
    st.nameTo,
    { name, kinds: ['synth', 'fx'] },
  );
}

/** 「| cut 800」のように、値を 1 つ取るもの */
function setParam(src: Notes, { name, args, named, from, nameTo }: Stage, cx: TrackCx): Notes {
  if (named.length)
    throw new LangError(`${name} is a parameter, so write just the value: ${name} 0.5`, named[0].from, named[0].to);
  const value = args[0] as Seq | Stack | undefined;
  if (!value?.items.length) throw new LangError(`${name} needs a value, for example ${name} 0.5`, from, nameTo);
  return withParam(src, name, build(value, 'num', cx));
}

/** 「| pluck decay=0.2」のように、音色を選ぶ */
function useSynth(src: Notes, def: Def, { name, args, named }: Stage, cx: TrackCx): Notes {
  const extra = args[0] as Seq | Stack | undefined;
  if (extra?.items.length)
    throw new LangError(`The sound ${name} needs named arguments, like ${name} cut=800`, extra.from, extra.to);
  const own = def.params.map(q => q.name);
  return named.reduce<Notes>(
    (p, a) => {
      if (!own.includes(a.name))
        throw new LangError(
          `Sound "${name}" has no argument ${a.name}${suggest(a.name, own) || `. Available: ${own.join(' ')}`}`,
          a.from,
          a.to,
        );
      return withParam(p, a.name, build(a.node, 'num', cx));
    },
    src.map((c): Tone => ({ ...c, sound: name })),
  );
}

/** fast や every のように、並びを変えるもの。乱数の種は cx.seed() を呼んだ順に決まるので、呼ぶ順を変えると音が変わる */
function transform(src: Notes, { name, args }: Stage, cx: TrackCx): Notes {
  // 引数の種類は、parser.ts の STAGES にある読み方で決まっている
  const node = (i: number) => args[i] as Node;
  const amount = (a: Node): P.Amount => (a.k === 'num' ? a.v : build(a, 'num', cx));
  const n = (i: number) => amount(node(i));
  /** 省ける引数。なければ or */
  const nOr = (i: number, or: number) => (args[i] ? n(i) : or);
  const chain = (i: number, from = src) => applyStages(from, (args[i] as Chain).stages, cx, false);
  switch (name) {
    case 'fast':
      return P.perCycle([n(0)], k => P.fast(k, src));
    case 'slow':
      return P.perCycle([n(0)], k => P.slow(k, src));
    case 'rev':
      return P.rev(src);
    case 'ply':
      return P.perCycle([n(0)], k => P.ply(k, src));
    case 'step':
      return P.perCycle([n(0)], k => P.fast(F(k).div(F(src.steps)), src));
    case 'shift':
      return P.perCycle([n(0)], k => P.shift(k, src));
    case 'prob': {
      const s = cx.seed();
      return P.perCycle([n(0)], k => P.prob(k, src, s));
    }
    case 'swing':
      return P.perCycle([n(0), nOr(1, 16)], (a, d) => P.swing(a, d, src));
    case 'chop': {
      const order = build(node(1), 'num', cx);
      return P.perCycle([n(0)], k => P.chop(k, order, src, cutParams));
    }
    case 'chord':
      return P.perCycle([n(0)], k =>
        P.stack(
          Array.from({ length: Math.max(1, Math.min(8, Math.round(k))) }, (_, i) =>
            src.map(c =>
              c.note != null
                ? { ...c, semi: (c.semi ?? 0) + [0, 4, 7, 11, 14, 17, 21, 24][i] }
                : { ...c, deg: (c.deg ?? 0) + i * 2 },
            ),
          ),
        ),
      );
    case 'arp': {
      const word = args.find(a => a.k === 'word');
      const rate = args.find(a => a.k !== 'word') as Node | undefined;
      const mode = word?.v ?? 'up';
      const modes = ['up', 'down', 'updown', 'random'];
      if (word && !modes.includes(mode))
        throw new LangError(`The arp order is one of ${modes.join(' / ')}`, word.from, word.to);
      return P.perCycle([rate ? amount(rate) : 0], r => P.arp(mode, r, src, pitchOf));
    }
    case 'every': {
      const q = chain(1);
      return P.perCycle([n(0)], k => P.every(k, src, q));
    }
    case 'maybe': {
      const [rest, some] = P.divide(n(0), src, cx.seed());
      return P.stack([rest, chain(1, some)]);
    }
    case 'off': {
      const q = chain(1);
      return P.stack([src, P.perCycle([n(0)], k => P.shift(k, q))]);
    }
    case 'jux': {
      const pan = (v: number) => P.pure(v);
      return P.stack([withParam(src, 'pan', pan(-0.7)), withParam(chain(0), 'pan', pan(0.7))]);
    }
    case 'toward': {
      // 中の並びの乱数は、その行だけを書いたときと同じになるように、始めから数える
      const other = args[1] as OtherPart;
      const own = { ...cx, seed: counter(seedOf(cx.name)) };
      return P.toward(n(0), src, applyStages(build(other.head, 'head', own), other.stages, own, false));
    }
    case 'density':
      return P.density(n(0), src, cutParams, moveParams);
    case 'beat':
      return P.structure(build(node(0), 'beat', cx), src, (c, v) => ({
        ...c,
        vel: (c.vel ?? 1) * (v > 0 && v !== 1 ? v : 1),
      }));
    case 'mask':
      return P.mask(build(node(0), 'beat', cx), src, v => v > 0);
    case 'add':
      return withValue(src, build(node(0), 'num', cx), (c, v) =>
        c.note != null ? { ...c, semi: (c.semi ?? 0) + v } : { ...c, deg: (c.deg ?? 0) + v },
      );
    case 'oct':
      return withValue(src, build(node(0), 'num', cx), (c, v) => ({ ...c, oct: (c.oct ?? 0) + v }));
    case 'semi':
      return withValue(src, build(node(0), 'num', cx), (c, v) => ({ ...c, semi: (c.semi ?? 0) + v }));
    case 'scale': {
      const s = parseScale(args[0] as Word, args[1] as Word | undefined);
      return src.map(c => ({ ...c, scale: s }));
    }
    default:
      throw new Error(`Unsupported transform: ${name}`);
  }
}
