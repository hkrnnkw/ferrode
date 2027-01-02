// 文法としては正しいが、書いた意味がなさそうな所を見つける。
// エンジンの実際の動きに合わせて判定し、確かに効かないものだけを知らせる。

import { F } from '../core/fraction.ts';
import type { Def, Expr } from '../dsp/protocol.ts';
import type { Compiled } from './compile.ts';
import { Pool, weigh } from './load.ts';
import { type Module, PARAMS } from './modules.ts';
import { getArgName, getNewName, getStageRoot, RENAMED } from './names.ts';
import { STAGES } from './parser.ts';
import type { Program, Track } from './program.ts';
import {
  type Arg,
  type DefSt,
  type Given,
  type Node,
  type OtherPart,
  type RawExpr,
  type Stage,
  type Statement,
  type TrackSt,
  type Word,
  filterByType,
} from './syntax.ts';

export interface Warning {
  message: string;
  from: number;
  to: number;
  /** main のほかのファイルなら、その場所 */
  file?: string;
}
type Warn = (message: string, from: number, to: number) => void;
/** 並びの中の、それ以上分かれないもの */
type Leaf = Extract<Node, { k: 'rest' | 'hit' | 'num' | 'note' | 'word' | 'signal' }>;

const BARS = 16; // 鳴るかどうかを確かめる小節数

/** 並びの中の葉(数・音名・x・音色名)を集める。くり返しの回数などの数は含めない */
export function collectLeaves(n: Arg | undefined, out: Leaf[] = []): Leaf[] {
  if (!n || n.k === 'chain' || n.k === 'part') return out;
  if (n.k === 'seq') for (const i of n.items) collectLeaves(i.node, out);
  else if (n.k === 'stack') for (const i of n.items) collectLeaves(i, out);
  else if ('body' in n) collectLeaves(n.body, out);
  else if ('node' in n) collectLeaves(n.node, out);
  else out.push(n);
  return out;
}

/** 動かない一つの数なら、その値 */
const getFixed = (n: Arg | undefined): number | undefined =>
  n?.k === 'num' ? n.v : n?.k === 'seq' && n.items.length === 1 ? getFixed(n.items[0].node) : undefined;

/** 変換と、いくつの ( ) の中にあるか */
type Nested = [Stage, depth: number];
/** 入れ子の変換も含めて、書かれた順に [変換, 深さ] を並べる。中の変換は、それを含む変換より先に来る */
function flattenStages(stages: Stage[], depth = 0, out: Nested[] = []): Nested[] {
  for (const s of stages) {
    for (const a of s.args) if (a.k === 'chain') flattenStages(a.stages, depth + 1, out);
    out.push([s, depth]);
  }
  return out;
}

/** 名前が何を指すかを調べるのに要るもの */
type Known = Pick<Program, 'params' | 'synths' | 'fx'>;
const getKind = (name: string, pg: Known) =>
  Object.hasOwn(STAGES, name)
    ? 'stage'
    : pg.params.has(name)
      ? 'param'
      : pg.synths.has(name)
        ? 'synth'
        : pg.fx.has(name)
          ? 'fx'
          : null;

/** トラックが鳴らしうる音色の名前 */
export function collectSounds(st: TrackSt | OtherPart, pg: Known): Set<string> {
  const top = st.stages.findLastIndex(s => getKind(s.name, pg) === 'synth');
  const out = new Set(
    st.stages
      .slice(Math.max(0, top))
      .flatMap(s => s.args.flatMap(a => (a.k === 'part' ? [...collectSounds(a, pg)] : []))),
  );
  for (const n of flattenStages(st.stages.slice(Math.max(0, top)))
    .filter(([s]) => getKind(s.name, pg) === 'synth')
    .map(([s]) => s.name))
    out.add(n);
  if (top < 0)
    for (const l of collectLeaves(st.head))
      if (l.k === 'word') out.add(l.v);
      else if (l.k !== 'rest') out.add('pluck');
  return out;
}

/** 解決済みの式が name を読むか。引数や途中の名前に隠されていれば別物 */
function reads(e: Expr, name: string): boolean {
  switch (e.op) {
    case 'num':
      return false;
    case 'var':
      return e.v === name;
    case 'let':
      for (const b of e.binds) {
        if (reads(b.expr, name)) return true;
        if (b.name === name) return false;
      }
      return reads(e.body, name);
    case 'user':
      return e.args.some(a => reads(a, name)) || (!e.params.includes(name) && reads(e.body, name));
    default:
      return e.args.some(a => reads(a, name));
  }
}
const pitched = new WeakMap<Def, boolean>();
/** 音の高さを使う音色か(bd や hh は使わない) */
export function usesPitch(def: Def): boolean {
  const known = pitched.get(def);
  if (known !== undefined) return known;
  const uses = !def.params.some(p => p.name === 'freq') && reads(def.body.body, 'freq');
  pitched.set(def, uses);
  return uses;
}

/** 解決前の式に出てくる名前 */
export function collectNames(e: RawExpr, out = new Set<string>()): Set<string> {
  if (e.op === 'name' || e.op === 'call') out.add(e.v);
  if (e.op === 'let') {
    for (const b of e.binds) collectNames(b.expr, out);
    collectNames(e.body, out);
  } else if ('args' in e) for (const a of e.args) collectNames(a, out);
  return out;
}

const NOTHING = 'changes nothing';
/** 効かないか鳴らないことの説明。silent は、音がまったく出ないもの */
interface Vain {
  text: string;
  silent: boolean;
}
const mute = (text: string): Vain => ({ text, silent: true });
/** 動かない数を渡したときに、効かないか音が消える値 */
const CONSTANT: Record<string, (v: number) => string | Vain | false> = {
  fast: v => (v <= 0 ? mute('Zero or less makes no sound') : v === 1 && `A factor of 1 ${NOTHING}`),
  slow: v => (v <= 0 ? mute('Zero or less makes no sound') : v === 1 && `A factor of 1 ${NOTHING}`),
  ply: v => Math.round(v) <= 1 && `Playing it once ${NOTHING}`,
  step: v => v <= 0 && mute('Zero or less makes no sound'),
  shift: v => v === 0 && `Shifting by 0 ${NOTHING}`,
  toward: v => (v <= 0 ? `An amount of 0 ${NOTHING}` : v >= 1 && 'An amount of 1 or more plays only the other pattern'),
  tilt: v => v === 0 && `A tilt of 0 ${NOTHING}`,
  density: v => v === 0 && `A density of 0 ${NOTHING}`,
  prob: v => (v >= 1 ? `A chance of 1 or more ${NOTHING}` : v <= 0 && mute('A chance of 0 makes no sound')),
  swing: v => v <= 0 && `An amount of 0 or less ${NOTHING}`,
  chord: v => Math.round(v) <= 1 && `A single note ${NOTHING}`,
  every: v => Math.round(v) <= 1 && '1 or less applies to every bar. Use 2 or more',
  maybe: v => (v <= 0 ? `A chance of 0 ${NOTHING}` : v >= 1 && 'A chance of 1 or more applies to every note'),
  add: v => v === 0 && `Adding 0 ${NOTHING}`,
  oct: v => v === 0 && `Moving by 0 ${NOTHING}`,
  semi: v => v === 0 && `Moving by 0 ${NOTHING}`,
  gain: v => v <= 0 && 'The volume is 0, so it is silent',
  level: v => v <= 0 && 'The volume is 0, so it is silent',
};
const RANGE: Record<string, [number, number]> = {
  pan: [-1, 1],
  tilt: [-1, 1],
  density: [-1, 1],
  res: [0, 1],
  crush: [0, 1],
};

const isDef = (s: Statement): s is DefSt => s.type === 'synth' || s.type === 'fn' || s.type === 'fx';

/** 定義の中の、使われていない引数や名前。names に、式に出てきた名前を集めて返す */
function lintDefs(statements: Statement[], warn: Warn, used: Set<string>): void {
  for (const st of statements)
    if (isDef(st)) {
      const names = collectNames(st.body);
      for (const p of st.params)
        if (!names.has(p.name)) warn(`The argument ${p.name} is never used in the expression`, p.from, p.to);
      for (const b of st.body.op === 'let' ? st.body.binds : [])
        if (!names.has(b.name)) warn(`"${b.name}" is never used after it is computed`, b.from, b.to);
      if (st.type === 'fx' && !names.has('in'))
        warn('There is no in here, so the incoming sound is thrown away', st.nameFrom, st.nameTo);
      for (const n of names) if (n !== st.name) used.add(`fn ${n}`);
    }
}
/** 取り込んだのに使っていないものと、自分の定義に隠れているもの */
function lintImports(statements: Statement[], warn: Warn, used: Set<string>): void {
  const own = new Set(statements.filter(isDef).map(s => `${s.type} ${s.name}`));
  for (const st of statements)
    if (st.type === 'import' && st.gives?.length) {
      const isLive = (g: Given) => used.has(`${g.kind} ${g.name}`) && !own.has(`${g.kind} ${g.name}`);
      const given = Map.groupBy(st.gives, g => g.name);
      if (!st.gives.some(isLive)) {
        warn(`Nothing from ${st.path} is used in this file`, st.from, st.pathTo);
        continue;
      }
      if (st.names)
        for (const n of st.names) {
          const mine = given.get(n.v) ?? [];
          if (!mine.some(isLive))
            warn(
              mine.some(g => own.has(`${g.kind} ${g.name}`))
                ? `"${n.v}" is also defined in this file, so the one from ${st.path} is not used`
                : `${n.v} is not used in this file`,
              n.from,
              n.to,
            );
        }
    }
}
/** 同じものを二度書いたとき、先のほうは使われない */
function lintTwice(statements: Statement[], warn: Warn): void {
  const getLabel = (s: Statement) => {
    switch (s.type) {
      case 'set':
        return s.key;
      case 'song':
        return 'song';
      case 'track':
      case 'import':
        return null;
      default:
        return `${s.type} ${s.name}`;
    }
  };
  const last = new Map<string, Statement>();
  for (const s of statements) {
    const k = getLabel(s);
    if (k) {
      const was = last.get(k);
      if (was)
        warn(
          `A later line also has "${k}", so this one is not used`,
          was.from,
          'nameTo' in was ? was.nameTo : was.from + k.length,
        );
      last.set(k, s);
    }
  }
}

/** 前の名前を使っている所。いまの名前を自分で別のものに付けていれば、前の名前が正しいので知らせない */
function lintOldNames(statements: Statement[], pg: Known & Pick<Program, 'fns'>, warn: Warn): void {
  const tell = (old: string, now: string, from: number, to: number) => {
    if (old !== now) warn(`${old} is now called ${now}. The old name still works`, from, to);
  };
  const isTaken = (name: string) => pg.params.has(name) || pg.synths.has(name) || pg.fx.has(name);
  const checkLeaves = (arg: Arg | undefined) => {
    for (const l of collectLeaves(arg))
      if (l.k === 'signal') {
        if (!pg.synths.has(l.v)) tell(l.word, l.v, l.from, l.from + l.word.length);
      } else if (l.k === 'word') {
        const def = pg.synths.get(l.v);
        if (def && pg.synths.get(def.name) === def) tell(l.v, def.name, l.from, l.to);
      }
  };
  const checkScale = (mode: { v: string | number; from: number; to: number } | undefined) => {
    if (mode) tell(String(mode.v), getNewName('scale', String(mode.v)), mode.from, mode.to);
  };
  const checkStage = (s: Stage, sounds: Def[]) => {
    const now = getNewName('stage', s.word);
    const kind = getKind(s.name, pg);
    if (!isTaken(now)) tell(s.word, now, s.from, s.nameTo);
    if (kind === 'param' && !sounds.some(d => d.params.some(p => p.name === s.name))) {
      const arg = sounds.map(d => getArgName(d, s.name)).find(n => n !== s.name && pg.params.has(n));
      if (arg) tell(s.word, arg, s.from, s.nameTo);
    }
    const table = kind === 'synth' ? pg.synths : kind === 'fx' ? pg.fx : null;
    const def = table?.get(s.name);
    if (def && !def.broken) {
      if (table?.get(def.name) === def) tell(s.word, def.name, s.from, s.nameTo);
      for (const a of s.named) tell(a.name, getArgName(def, a.name), a.from, a.to);
    }
    if (s.name === 'scale') checkScale(s.args[1] as Word | undefined);
    for (const a of [...s.args, ...s.named.map(n => n.node)]) checkPart(a);
  };
  const checkPart = (a: Arg) => {
    if (a.k === 'part') checkLine(a);
    else if (a.k === 'chain') for (const s of a.stages) checkStage(s, []);
    else checkLeaves(a);
  };
  const checkLine = (line: TrackSt | OtherPart) => {
    const sounds = [...collectSounds(line, pg)].flatMap(n => pg.synths.get(n) ?? []);
    checkLeaves(line.head);
    for (const s of line.stages) checkStage(s, sounds);
  };
  const checkExpr = (e: RawExpr, local: ReadonlySet<string>): void => {
    if (e.op === 'let') {
      const inner = new Set(local);
      for (const b of e.binds) {
        checkExpr(b.expr, inner);
        inner.add(b.name);
      }
      return checkExpr(e.body, inner);
    }
    if (e.op === 'name' || e.op === 'call') {
      const now = getNewName('part', e.v);
      const isMine = pg.fns.has(e.v) || pg.fns.has(now) || (e.op === 'name' && local.has(e.v));
      if (!isMine) tell(e.v, now, e.from, e.from + e.v.length);
    }
    if ('args' in e) for (const a of e.args) checkExpr(a, local);
  };
  for (const st of statements)
    if (st.type === 'track') checkLine(st);
    else if (isDef(st)) checkExpr(st.body, new Set(st.params.map(p => p.name)));
    else if (st.type === 'set' && st.key === 'scale') checkScale(st.args[1]);
}
/** 組み込みの言葉と同じ名前を、自分の音色・fx・引数に付けている所。組み込みのほうは、前の名前で呼ぶ */
function lintTakenNames(statements: Statement[], warn: Warn): void {
  const signals = Object.entries(RENAMED.signal);
  for (const st of statements) {
    if (st.type !== 'synth' && st.type !== 'fx') continue;
    const names = [
      { name: st.name, from: st.nameFrom, to: st.nameTo, signal: st.type === 'synth' },
      ...(st.type === 'synth' ? st.params.map(p => ({ ...p, signal: false })) : []),
    ];
    for (const { name, from, to, signal } of names) {
      const root = getStageRoot(name);
      const old = root === name ? signal && signals.find(([, now]) => now === name)?.[0] : root;
      if (old) warn(`${name} is also built in. Here it means yours, and ${old} means the built-in one`, from, to);
    }
  }
}

/** main 以外のファイル。どこからも使われていない定義は、置いてあるだけかもしれないので知らせない */
export function lintModule({ statements, errors, ...scope }: Module): Warning[] {
  const out: Warning[] = [];
  const warn: Warn = (message, from, to) => out.push({ message, from, to: Math.max(to, from + 1) });
  const used = new Set<string>();
  lintTwice(statements, warn);
  lintDefs(statements, warn, used);
  lintOldNames(statements, scope, warn);
  lintTakenNames(statements, warn);
  if (!errors.length) lintImports(statements, warn, used);
  return out.sort((a, b) => a.from - b.from);
}

export function lint({ statements, program: pg, errors }: Compiled): Warning[] {
  const out: Warning[] = [];
  const warn: Warn = (message, from, to) => out.push({ message, from, to: Math.max(to, from + 1) });
  const pickType = <T extends Statement['type']>(t: T) => filterByType(statements, t);
  const clean = !errors.length;
  const tracks = pickType('track').filter(t => pg.tracks.get(t.name)?.stale === false);
  const used = new Set<string>();

  const pool = new Pool(tracks.length);
  for (const st of tracks) pool.run(() => lintTrack(st, pg, warn, used));

  lintTwice(statements, warn);
  lintDefs(statements, warn, used);
  lintOldNames(
    statements.filter(s => s.type !== 'track' || pg.tracks.get(s.name)?.stale === false),
    pg,
    warn,
  );
  lintTakenNames(statements, warn);

  /* 場面と曲 */
  const song = pickType('song').at(-1);
  const played = new Set(song?.body.items.flatMap(i => (i.node.k === 'word' ? i.node.v : [])));
  for (const st of pickType('scene')) {
    if (!song) warn('There is no song line, so scenes are not used (every track plays)', st.from, st.nameTo);
    else if (!played.has(st.name))
      warn(`song does not include "${st.name}", so this scene is not used`, st.nameFrom, st.nameTo);
    const set = new Set<string>();
    for (const it of st.items) {
      const had = set.has(it.v);
      if (it.v === 'all') for (const t of tracks) it.neg ? set.delete(t.name) : set.add(t.name);
      else if (it.neg) {
        if (!had && clean) warn(`${it.v} is not in this scene yet, so there is nothing to remove`, it.from - 1, it.to);
        set.delete(it.v);
      } else set.add(it.v);
    }
  }
  if (pg.song && clean)
    for (const st of tracks) {
      const t = pg.tracks.get(st.name);
      if (t && !t.bus && !t.mute && ![...played].some(n => pg.scenes.get(n)?.has(st.name)))
        warn('Not in any scene of the song, so it never plays', st.nameFrom, st.nameFrom + st.name.length);
    }

  /* どこからも使われていないもの。誤りのある行が使っているかもしれないので、誤りがないときだけ */
  if (clean) {
    lintImports(statements, warn, used);
    for (const t of ['synth', 'fn', 'fx'] as const)
      for (const st of pickType(t))
        if (!used.has(`${t} ${st.name}`)) warn(`${t} ${st.name} is not used anywhere`, st.nameFrom, st.nameTo);
    for (const st of pickType('set'))
      if ((st.key === 'echo' || st.key === 'room') && !used.has(`param ${st.key}`))
        warn(
          `No track sends to it with | ${st.key} 0.3, so this setting has no effect`,
          st.from,
          st.from + st.key.length,
        );
    const fed = new Set([...pg.tracks.values()].flatMap(({ route: { to, sends } }) => [to, ...sends].map(l => l?.to)));
    for (const st of tracks)
      if (pg.tracks.get(st.name)?.bus && !fed.has(st.name))
        warn(
          `Nothing is sent to this bus. Add | send ${st.name} 0.3 to a track`,
          st.nameFrom,
          st.nameFrom + st.name.length,
        );
  }
  return out.sort((a, b) => a.from - b.from);
}

/** 決まった値のせいで、効かないか鳴らない変換なら、その説明 */
function explainPointless(s: Stage): Vain | null {
  const value = getFixed(s.args[0]);
  const said = value !== undefined && Object.hasOwn(CONSTANT, s.name) && CONSTANT[s.name](value);
  if (!said) return null;
  return typeof said === 'string' ? { text: said, silent: false } : said;
}
/** この行が使っている音色・fx・パラメータを used に加える */
function markUsed(head: Arg, stages: Stage[], pg: Program, used: Set<string>): void {
  for (const l of collectLeaves(head)) if (l.k === 'word') used.add(`synth ${l.v}`);
  for (const [s] of flattenStages(stages)) {
    used.add(`${getKind(s.name, pg)} ${s.name}`);
    for (const a of s.args) if (a.k === 'part') markUsed(a.head, a.stages, pg, used); // toward の、もう一つの並び
  }
}

/** 変換の最初の引数にある数のうち、効かないもの */
function lintNumbers(s: Stage, warn: Warn): void {
  const range = Object.hasOwn(RANGE, s.name) ? RANGE[s.name] : null;
  for (const l of collectLeaves(s.args[0])) {
    if (l.k !== 'num') continue;
    if (range && (l.v < range[0] || l.v > range[1])) {
      const [lo, hi] = range;
      warn(`${s.word} goes from ${lo} to ${hi}. ${l.v} is the same as ${l.v < lo ? lo : hi}`, l.from, l.to);
    }
    if ((s.name === 'lpf' || s.name === 'hpf') && l.v < 20)
      warn(
        `${s.name} is in Hz. At ${l.v} ${s.name === 'lpf' ? 'almost nothing is left' : 'nothing is removed'}`,
        l.from,
        l.to,
      );
    if (s.name === 'beat' && l.v === 0) warn(`In ${s.word}, 0 is a hit too. Write "." for a rest`, l.from, l.to);
  }
}
/** chop の断片の番号 */
function lintChop(s: Stage, warn: Warn): void {
  const value = getFixed(s.args[0]);
  if (value === undefined) return;
  const inner = s.args[1];
  const n = Math.round(value);
  const order = inner?.k === 'seq' ? inner.items : [];
  if (order.length === n && order.every((o, i) => o.w === 1 && o.node.k === 'num' && o.node.v === i))
    warn(`Playing the slices in their own order ${NOTHING}`, s.from, s.to);
  for (const l of collectLeaves(inner))
    if (l.k === 'num' && (l.v < 0 || l.v >= n))
      warn(
        `chop ${n} has slices 0 to ${n - 1}. ${l.v} wraps around to ${((Math.round(l.v) % n) + n) % n}`,
        l.from,
        l.to,
      );
}
/** 変換一つだけを見て分かること */
function lintStage(s: Stage, pg: Program, warn: Warn): void {
  const inner = s.args[1];
  const said = explainPointless(s);
  if (said) warn(said.text, s.from, s.to);
  if (getKind(s.name, pg) === 'fx' && getFixed(s.args[0]) === 0)
    warn('The mix is 0, so the fx cannot be heard', s.from, s.to);
  if (s.name === 'send' && getFixed(inner) === 0) warn('The amount is 0, so nothing reaches the bus', s.from, s.to);
  if (s.name === 'duck' && getFixed(inner) === 0) warn(`A depth of 0 ${NOTHING}`, s.from, s.to);
  if ((s.name === 'every' || s.name === 'maybe') && inner?.k === 'chain' && inner.stages.length === 0)
    warn('There is no transform inside ( ), so nothing changes', s.from, s.to);
  lintNumbers(s, warn);
  if (s.name === 'chop') lintChop(s, warn);
  if (s.name === 'send' || s.name === 'to') {
    const to = (s.args[0] as Word).v;
    if (pg.tracks.get(to)?.mute)
      warn(
        `The bus ${to} is muted, so ${s.name === 'to' ? 'this track is silent' : 'what you send is silent'}`,
        s.from,
        s.to,
      );
  }
}

/** パラメータを決めている所。書いた場所がなければ、jux が決めている */
type Setter = { name: string; d: number; by: string; self?: boolean; from?: number; to?: number };
/** top は、鳴る音色を決めている変換の番号。それより前の音色の引数は数えない */
const collectSetters = (all: Nested[], top: number, pg: Program): Setter[] =>
  all.flatMap(([s, d], i): Setter[] => {
    const kind = getKind(s.name, pg);
    if (kind === 'param') return [{ name: s.name, d, by: s.word, from: s.from, to: s.to }];
    if (s.name === 'jux') return [{ name: 'pan', d, by: s.word, self: true }];
    return kind === 'synth' && i >= top
      ? s.named.map(a => ({
          name: a.name,
          d,
          by: `${s.name} ${a.name}=`,
          from: a.from,
          to: a.node.to ?? collectLeaves(a.node).at(-1)?.to ?? a.to,
        }))
      : [];
  });

/** 後ろの音色に置き換えられて、鳴らない音色 */
function lintReplaced(st: TrackSt, all: Nested[], top: number, pg: Program, warn: Warn): void {
  if (top < 0) return;
  const by = all[top][0].name;
  for (const w of collectLeaves(st.head))
    if (w.k === 'word') warn(`Replaced by | ${by} later in the line, so ${w.v} never plays`, w.from, w.to);
  for (const [s] of all.slice(0, top))
    if (getKind(s.name, pg) === 'synth')
      warn(`Replaced by | ${by} later in the line, so ${s.name} never plays`, s.from, s.nameTo);
}
/** 後ろの指定に上書きされて、効かないパラメータ */
function lintOverridden(sets: Setter[], warn: Warn): void {
  sets.forEach((s, i) => {
    const next = s.from !== undefined && sets.slice(i + 1).find(n => n.d === 0 && n.name === s.name);
    if (next)
      warn(
        next.self
          ? `${next.by} sets the stereo position itself, so this pan has no effect`
          : `Overridden by ${next.by} later in the line, so this has no effect`,
        s.from ?? 0,
        s.to ?? 0,
      );
  });
}
/** 選んだ音色では効かないもの */
function lintUnheard(st: TrackSt, all: Nested[], sets: Setter[], pg: Program, warn: Warn): void {
  const sounds = [...collectSounds(st, pg)];
  const defs = sounds.flatMap(n => pg.synths.get(n) ?? []);
  const list = sounds.join(', ');
  const own = [...new Set(defs.flatMap(d => d.params.map(p => p.name)))];
  for (const s of sets)
    if (
      s.from !== undefined &&
      !PARAMS.includes(s.name) &&
      defs.length &&
      !defs.some(d => own.includes(getArgName(d, s.name)))
    )
      warn(
        `${list} has no argument ${s.name}, so this has no effect${own.length ? `. Available: ${own.join(' ')}` : ''}`,
        s.from,
        s.to ?? s.from,
      );
  const res = all.find(([s]) => s.name === 'res')?.[0];
  if (res && !all.some(([s]) => s.name === 'lpf'))
    warn('res shapes the lpf, so it has no effect without one', res.from, res.to);
  if (!defs.length || defs.some(usesPitch)) return;
  for (const [s] of all)
    if (['add', 'oct', 'semi', 'scale', 'glide', 'chord'].includes(s.name))
      warn(
        `${list} ignores pitch, so ${s.name === 'chord' ? 'this only stacks the same sound' : `${s.name} has no effect`}`,
        s.from,
        s.to,
      );
  const pitches = collectLeaves(st.head).flatMap(l => (l.k === 'num' || l.k === 'note' ? l : []));
  if (new Set(pitches.map(l => `${l.k}${l.v}`)).size > 1)
    warn(
      `${list} ignores pitch, so every number sounds the same. Write "." for a rest`,
      pitches[0].from,
      pitches[pitches.length - 1].to,
    );
}

/** 鳴るかどうかが、くり返すたびに変わる並びか */
const hasChance = (n: Node): boolean =>
  n.k === 'prob' ||
  n.k === 'pick' ||
  ('body' in n && hasChance(n.body)) ||
  ('node' in n && hasChance(n.node)) ||
  (n.k === 'seq' && n.items.some(i => hasChance(i.node))) ||
  (n.k === 'stack' && n.items.some(hasChance));
/** 一度も鳴らないトラック */
function lintSilent(st: TrackSt, all: Nested[], track: Track, warn: Warn): void {
  const nameTo = st.nameFrom + st.name.length;
  if (all.some(([s]) => explainPointless(s)?.silent)) return; // もう知らせた
  if (!collectLeaves(st.head).length)
    return warn('No pattern, so nothing plays. Write x..x or 0 2 4 after the ":"', st.nameFrom, nameTo);
  if (hasChance(st.head) || all.some(([s]) => s.name === 'prob')) return; // たまにしか鳴らないのは意図どおり
  for (let c = 0; c < BARS; c++) if (weigh(track, F(c)).notes) return;
  warn(`Never plays once in ${BARS} bars`, st.nameFrom, nameTo);
}

function lintTrack(st: TrackSt, pg: Program, warn: Warn, used: Set<string>): void {
  const track = pg.tracks.get(st.name);
  if (!track) return;
  const all = flattenStages(st.stages);
  markUsed(st.head, st.stages, pg, used);
  for (const [s] of all) lintStage(s, pg, warn);
  if (track.bus) return;
  const top = all.findLastIndex(([s, d]) => d === 0 && getKind(s.name, pg) === 'synth');
  const sets = collectSetters(all, top, pg);
  lintReplaced(st, all, top, pg, warn);
  lintOverridden(sets, warn);
  lintUnheard(st, all, sets, pg, warn);
  lintSilent(st, all, track, warn);
}
