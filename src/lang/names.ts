// 名前を変えた言葉の、前の名前。前に書いた曲も読めるように、どちらの名前でも同じ意味になる。
// 読んだ所でいまの名前にそろえるので、その先で前の名前を見るのは、注意(lint.ts)と説明、候補だけ。

import { type PartName, isPart } from '../dsp/parts.ts';
import type { Def } from '../dsp/protocol.ts';

type Names = Readonly<Record<string, string>>;

/** 前の名前 → いまの名前 */
export const RENAMED = {
  /** 変換とパラメータ */
  stage: { len: 'gate', beat: 'rhythm', ply: 'roll', jux: 'sides', off: 'copy', step: 'grid' } as Names,
  signal: { perlin: 'drift' } as Names,
  part: { sin: 'sine', sqr: 'square', mem: 'prev', super: 'supersaw', sh: 'hold' } as Names,
  synth: { shk: 'shaker' } as Names,
  fx: { tube: 'pipe' } as Names,
  scale: { minorpenta: 'pentaminor', yo: 'ritsu' } as Names,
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
