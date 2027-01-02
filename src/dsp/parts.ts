// 音色の部品の一覧。名前と引数だけを持ち、音の計算は synth.ts にある。言語の側は、こちらだけを見る。

export interface Part {
  /** [名前, 初期値]。初期値がなければ必須 */
  readonly params: readonly (readonly [name: string, value?: number])[];
  /** 発音の瞬間を基準に動くので、fx では使えない */
  readonly note?: true;
  /** 音を計算せず、左右の配線だけを変える */
  readonly wire?: true;
  /** 数でなければならない引数 */
  readonly constant?: readonly string[];
}

const TABLE = {
  sine: { params: [['freq'], ['phase', 0]] },
  saw: { params: [['freq']] },
  tri: { params: [['freq']] },
  square: { params: [['freq']] },
  pulse: { params: [['freq'], ['width', 0.5]] },
  supersaw: { params: [['freq'], ['detune', 0.3]] },
  noise: { params: [] },
  hold: { params: [['rate']] },
  string: { note: true, params: [['freq'], ['bright', 0.5], ['time', 2]] },

  prev: { params: [['in']] },
  // バッファの大きさは、音が鳴る前に決まっていなければならない
  delay: { params: [['in'], ['time'], ['max', 1]], constant: ['max'] },

  lpf: { params: [['in'], ['cut'], ['res', 0]] },
  bpf: { params: [['in'], ['cut'], ['res', 0]] },
  hpf: { params: [['in'], ['cut'], ['res', 0]] },

  adsr: {
    note: true,
    params: [
      ['a', 0.01],
      ['d', 0.1],
      ['s', 0.7],
      ['r', 0.1],
    ],
  },
  perc: {
    note: true,
    params: [
      ['a', 0.001],
      ['d', 0.3],
    ],
  },
  decay: { note: true, params: [['time', 0.2]] },
  ramp: { note: true, params: [['from'], ['to'], ['time', 0.1]] },

  amp: { params: [['in'], ['level']] },
  drive: { params: [['in'], ['amount', 2]] },
  tanh: { params: [['in']] },
  fold: { params: [['in'], ['amount', 2]] },
  crush: { params: [['in'], ['bits', 6]] },
  mix: { params: [['a'], ['b'], ['balance', 0.5]] },
  abs: { params: [['in']] },
  min: { params: [['a'], ['b']] },
  max: { params: [['a'], ['b']] },
  pair: { wire: true, params: [['left'], ['right']] },
  left: { wire: true, params: [['in']] },
  right: { wire: true, params: [['in']] },
  swap: { wire: true, params: [['in']] },
  mono: { wire: true, params: [['in']] },
  pow: { params: [['a'], ['b']] },
  exp: { params: [['in']] },
  tan: { params: [['in']] },
  frac: { params: [['in']] },
  floor: { params: [['in']] },
} as const satisfies Record<string, Part>;

export type PartName = keyof typeof TABLE;
export type WireName = { [K in PartName]: (typeof TABLE)[K] extends { wire: true } ? K : never }[PartName];

export const PARTS: Readonly<Record<PartName, Part>> = TABLE;
export const PART_NAMES = Object.keys(TABLE) as PartName[];
export const isPart = (name: string): name is PartName => Object.hasOwn(TABLE, name);
