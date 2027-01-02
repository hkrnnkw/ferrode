// 名前を変えた言葉の、前の名前。前に書いた曲も読めるように、どちらの名前でも同じ意味になる。
// 前の名前には注意(lint.ts)を出し、説明と候補は新しい名前で見せる。
//
// 前に書いた曲では、いまの名前を、音色や引数の名前として自分で付けていることがある。
// その曲の中では、いつも自分で付けたほうを指す。組み込みのものは、前の名前で呼べる

import { type PartName, isPart } from '../dsp/parts.ts';
import type { Def } from '../dsp/protocol.ts';

type Names = Readonly<Record<string, string>>;

/** 変換とパラメータ。構文木の中では、ずっと前の名前で呼ぶ(自分で付けた gate などと取り違えないため)。書いてあった名前は Stage の word にある */
const STAGE: Names = { len: 'gate', beat: 'rhythm', ply: 'roll', jux: 'sides', off: 'copy', step: 'grid' };
/** 前の名前 → いまの名前。変換とパラメータのほかは、読んだ所でいまの名前にそろえる */
export const RENAMED = {
  stage: STAGE,
  signal: { perlin: 'drift' } as Names,
  part: { sin: 'sine', sqr: 'square', mem: 'prev', super: 'supersaw', sh: 'hold' } as Names,
  synth: { shk: 'shaker' } as Names,
  fx: { tube: 'pipe' } as Names,
  scale: { minorpenta: 'pentaminor' } as Names,
};
type Group = keyof typeof RENAMED;
/** 標準の音色と fx の、引数の前の名前 */
const ARGS: Readonly<Record<string, Names>> = {
  acid: { reso: 'squelch' },
  tape: { repeat: 'feedback' },
  pingpong: { repeat: 'feedback' },
};

/** いまの名前。変えていなければ、そのまま */
export const getNewName = (group: Group, name: string): string =>
  Object.hasOwn(RENAMED[group], name) ? RENAMED[group][name] : name;
const STAGE_ROOTS = new Map(Object.entries(STAGE).map(([old, now]) => [now, old]));
/** 変換とパラメータの、構文木の中での名前 */
export const getStageRoot = (word: string): string => STAGE_ROOTS.get(word) ?? word;

/** 部品の、いまの名前。部品でなければ null */
export const findPart = (name: string): PartName | null => {
  const now = getNewName('part', name);
  return isPart(now) ? now : null;
};

const NO_NAMES: Names = {};
const standard = new WeakSet<Def>();
/** 標準の音色や fx として登録する。同じ名前で自分が書いたものと見分けるため */
export const markStandard = (def: Def): Def => {
  standard.add(def);
  return def;
};
export const isStandard = (def: unknown): boolean => standard.has(def as Def);
/** 標準のものなら、引数の前の名前 → いまの名前 */
export const getOldArgs = (name: string, isBuiltin: boolean): Names =>
  isBuiltin && Object.hasOwn(ARGS, name) ? ARGS[name] : NO_NAMES;
/** def の引数の、いまの名前 */
export const getArgName = (def: Def, name: string): string => {
  const olds = getOldArgs(def.name, isStandard(def));
  return Object.hasOwn(olds, name) ? olds[name] : name;
};

const FORMER = new Map<string, string[]>();
for (const names of [...Object.values(RENAMED), ...Object.values(ARGS)])
  for (const [old, now] of Object.entries(names)) FORMER.set(now, [...(FORMER.get(now) ?? []), old]);
/** now の前の名前。候補を、前の名前からも探せるようにする */
export const listFormerNames = (now: string): readonly string[] => FORMER.get(now) ?? [];
