// 構文木を、時間について問い合わせのできる Program に変える。

import { makeCounter } from '../core/counter.ts';
import { F } from '../core/fraction.ts';
import { guesses, parts } from '../core/meter.ts';
import * as P from '../core/pattern.ts';
import { build } from './build.ts';
import { type Full, MOST, Pool, weigh } from './load.ts';
import { type Files, type Modules, BUILTIN, define, link, makeLister, NONE, pointOut, findReached } from './modules.ts';
import { LETTERS, parse, LangError, suggest } from './parser.ts';
import { Program } from './program.ts';
import type { Route, Track } from './program.ts';
import { type SharedCx, type TrackCx, sortRoutes } from './route.ts';
import { parseScale } from './scales.ts';
import { applyStages, deriveSeed } from './stages.ts';
import {
  type SceneSt,
  type Setting,
  type SetSt,
  type SongSt,
  type Statement,
  type TrackSt,
  filterByType,
} from './syntax.ts';

export { PARAMS } from './modules.ts';
export { convertDegreeToMidi, parseScale, SCALES } from './scales.ts';
export { Program };
export const builtinSynths = BUILTIN.synths;
export const builtinFns = BUILTIN.fns;
export const builtinFx = BUILTIN.fx;

export interface Compiled {
  program: Program;
  errors: LangError[];
  statements: Statement[];
  modules: Modules;
}

/**
 * ソースを Program にする。誤りのある文だけは前回(prev)の内容を引き継ぐので、
 * 演奏中に書き損じても音は止まらない。
 * files は main のほかのファイル(場所 → 文字)。import されているものの誤りも errors に入り、file に場所が付く
 */
export function compile(src: string, prev: Program | null = null, files: Files = NONE): Compiled {
  guesses.fill(GUESS);
  parts.fill(PARTS);
  const modules = link(files, prev?.modules);
  const { statements: written, errors } = parse(src, makeLister(modules, files));
  const pickType = <T extends Statement['type']>(type: T) => filterByType(written, type);
  if (prev && src.length > LETTERS) return { program: prev, errors, statements: written, modules }; // 一行も読んでいない
  const pg = new Program();
  const defined = define({ statements: written, errors, prev, get: p => modules.get(p), files });
  const { statements, failed, attempt, broken, params, own, fns, synths, fx } = defined; // attempt は、投げられた誤りを errors と failed に入れる
  Object.assign(pg, { fns, synths, fx, params, own, modules });

  for (const st of pickType('set')) attempt(null, () => applySetting(pg, st));

  const tracks = pickType('track');
  const trackNames = new Set([...tracks.map(t => t.name), ...[...failed].filter(f => !/^(synth|fn|fx) /.test(f))]);
  const buses = new Set<string>([
    ...tracks.filter(isBus).map(t => t.name),
    ...[...failed].filter(n => prev?.tracks.get(n)?.bus),
  ]);
  const cx: SharedCx = { broken, synths, params, fx, trackNames, buses };
  const pool = new Pool(tracks.length);
  for (const st of tracks)
    attempt(st.name, () => {
      if (pg.tracks.has(st.name))
        throw new LangError(
          `There are two tracks named "${st.name}". Rename one of them`,
          st.nameFrom,
          st.nameFrom + st.name.length,
        );
      pg.tracks.set(st.name, makePlayable(st, cx, pool));
    });
  for (const name of failed) {
    const old = prev?.tracks.get(name);
    if (old && !pg.tracks.has(name)) pg.tracks.set(name, { ...old, stale: true });
  }
  // 画面の並びが書き損じで入れ替わらないよう、ソースの順にそろえる
  const order = new Map([
    ...errors.flatMap((e): [string, number][] => (e.owner ? [[e.owner, e.from]] : [])),
    ...tracks.map((t): [string, number] => [t.name, t.from]),
  ]);
  const getPlace = (name: string) => order.get(name) ?? NaN;
  pg.tracks = new Map([...pg.tracks].sort((a, b) => getPlace(a[0]) - getPlace(b[0])));
  attempt(null, () => sortRoutes(pg));
  pg.anySolo = [...pg.tracks.values()].some(t => t.solo);

  for (const st of pickType('scene'))
    attempt(null, () => pg.scenes.set(st.name, resolveMembers(st, trackNames, buses)));
  const song = pickType('song').pop();
  if (song) attempt(null, () => applySong(pg, song));

  errors.sort((a, b) => a.from - b.from);
  pointOut(errors, modules);
  for (const p of findReached(statements, modules)) for (const e of modules.get(p)?.errors ?? []) errors.push(e);
  return { program: pg, errors, statements, modules };
}

/** 「名前: in」で始まる行か */
const isBus = ({ head }: TrackSt) =>
  head.k === 'seq' && head.items.length === 1 && head.items[0].node.k === 'word' && head.items[0].node.v === 'in';

const GUESS = 1 << 24; // 打ち間違いの候補を探す手間。数千か所の打ち間違いまで候補を出せる
const PARTS = 1 << 19; // 音色・fx・fn を広げた部品の、全部での数。一つあたりの上限(1500)まで使ったものを、350 個ほど書ける
const AHEAD = 4; // 音が多すぎないか、先に調べておく小節数。この先は、鳴らすときに見分ける

/** トラックを作る。音が多すぎて鳴らせなければ、誤りにする */
function makePlayable(st: TrackSt, shared: SharedCx, pool: Pool): Track {
  const made: Track[] = [];
  /** 鳴らせない小節 */
  const over: { bar: number; full: Full }[] = [];
  const done = pool.run(() => {
    const track = makeTrack(st, shared);
    for (let c = 0; c < AHEAD && !over.length; c++) {
      const { full } = weigh(track, F(c));
      if (full) over.push({ bar: c + 1, full });
    }
    made.push(track);
  });
  const fail = (message: string) => new LangError(message, st.nameFrom, st.nameFrom + st.name.length);
  if (!done) throw fail('This tune has too many notes to play together');
  for (const { bar, full } of over)
    throw fail(
      full === 'notes'
        ? `${st.name} has too many notes in bar ${bar}. A track can play up to ${MOST} in one bar`
        : `The values in ${st.name} move too finely to work out in bar ${bar}`,
    );
  return made[0];
}

function makeTrack(st: TrackSt, shared: SharedCx): Track {
  const { name, mute, solo } = st;
  const route: Route = { fx: [], sends: [], to: null, level: 1, duck: null };
  const cx: TrackCx = { ...shared, name, drawSeed: makeCounter(deriveSeed(name)), route };
  const bus = isBus(st);
  if (bus && solo)
    throw new LangError('A bus cannot be soloed. Put ! on the tracks that feed it', st.from, st.nameFrom);
  const pattern = applyStages(bus ? P.silence : build(st.head, 'head', cx), st.stages, cx, true);
  return { name, pattern, mute, solo, bus, route, synths: cx.synths, stale: false };
}

/** scene で鳴るトラックの名前。左から順に、足したり(名前)外したり(-名前)する */
function resolveMembers(st: SceneSt, trackNames: Set<string>, buses: Set<string>): Set<string> {
  const set = new Set<string>();
  for (const it of st.items) {
    const names = it.v === 'all' ? [...trackNames] : [it.v];
    if (it.v !== 'all' && !trackNames.has(it.v))
      throw new LangError(`No track named "${it.v}"${suggest(it.v, trackNames)}`, it.from, it.to);
    if (buses.has(it.v))
      throw new LangError(
        `${it.v} is a bus, so it keeps working without being in a scene. Put - at the start of its line to stop it`,
        it.from,
        it.to,
      );
    for (const n of names) it.neg ? set.delete(n) : set.add(n);
  }
  return set;
}

function applySong(pg: Program, song: SongSt): void {
  const items = song.body.items.map(({ node, w }): [P.Pattern<string>, number] => {
    if (node.k !== 'word')
      throw new LangError(
        'song only takes scene names. Give the length in bars: intro@4',
        node.from ?? song.from,
        node.to ?? song.to,
      );
    if (!pg.scenes.has(node.v))
      throw new LangError(`No scene named "${node.v}"${suggest(node.v, pg.scenes.keys())}`, node.from, node.to);
    return [P.makePure(node.v, [node.from, node.to]), w];
  });
  pg.song = P.alternate(items);
  pg.songBars = items.reduce((a, [, w]) => a + w, 0);
}

/** tempo・meter・scale など、曲全体の設定 */
function applySetting(pg: Program, { key, args }: SetSt): void {
  const [a, b] = args;
  const readNum = (x: Setting | undefined, lo: number, hi: number, what: string) => {
    if (typeof x?.v !== 'number')
      throw new LangError(`${what} must be a number`, x?.from ?? args[0].from, x?.to ?? args[0].to);
    const v = x.v / (x.den ?? 1);
    if (!(v >= lo && v <= hi)) throw new LangError(`${what} must be between ${lo} and ${hi}`, x.from, x.to);
    return v;
  };
  if (key === 'tempo') pg.tempo = readNum(a, 20, 400, 'The tempo');
  else if (key === 'meter') {
    if (!a.den) throw new LangError('Write the meter as a fraction: meter 7/8', a.from, a.to);
    pg.beats = readNum(a, 0.0625, 8, 'The meter') * 4;
  } else if (key === 'room') pg.room = readNum(a, 0, 1, 'The reverb length');
  else if (key === 'master') pg.master = readNum(a, 0, 1.5, 'The master volume');
  else if (key === 'echo')
    pg.echo = {
      time: readNum(a, 0.001, 2, 'The echo time'),
      feedback: b ? readNum(b, 0, 0.95, 'The echo repeat') : 0.45,
    };
  else if (key === 'scale') pg.scale = parseScale({ ...a, v: String(a.v) }, b && { ...b, v: String(b.v) });
}
