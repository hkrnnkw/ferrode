// 音階と、その度数から高さへの変換

import type { Spot } from './syntax.ts';
import { getNewName } from './names.ts';
import { LangError, suggest } from './parser.ts';

/** 主音の高さ(MIDI)と、そこからの音の並び */
export interface Scale {
  root: number;
  steps: number[];
  name: string;
}

export const SCALES: Record<string, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
  pentaminor: [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
  whole: [0, 2, 4, 6, 8, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  // 日本の音階
  yo: [0, 2, 5, 7, 9],
  miyako: [0, 1, 5, 7, 8],
  ritsu: [0, 2, 5, 7, 9],
  ryukyu: [0, 4, 5, 7, 11],
  hirajoshi: [0, 2, 3, 7, 8],
  iwato: [0, 1, 5, 6, 10],
};

const PC: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
export const parseScale = (root: Spot, mode?: Spot): Scale => {
  const m = /^([a-g])([#b]?)$/i.exec(root.v);
  if (!m)
    throw new LangError(`"${root.v}" is not a root note. Use c d e f g a b, with # or b if needed`, root.from, root.to);
  const name = getNewName('scale', mode?.v ?? 'major');
  if (mode && !Object.hasOwn(SCALES, name))
    throw new LangError(
      `No scale named "${name}"${suggest(name, Object.keys(SCALES)) || `. Available: ${Object.keys(SCALES).join(' ')}`}`,
      mode.from,
      mode.to,
    );
  const pc = PC[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return { root: pc > 6 ? 48 + pc : 60 + pc, steps: SCALES[name], name: `${root.v} ${name}` };
};

/** 音階の度数(0 = 主音)を MIDI ノート番号へ */
export function convertDegreeToMidi(deg: number, { root, steps }: Scale): number {
  const lo = Math.floor(deg);
  const n = steps.length;
  const toMidi = (d: number) => root + 12 * Math.floor(d / n) + steps[((d % n) + n) % n];
  return toMidi(lo) + (toMidi(lo + 1) - toMidi(lo)) * (deg - lo);
}
