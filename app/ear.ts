// 案を、画面に出す前に裏で鳴らして聞く。磁石の置き場所は、ここで測った値で決まる

import { F } from '../src/core/fraction.ts';
import type { Program } from '../src/lang/program.ts';
import { renderSteps } from '../src/runtime/render.ts';
import { TURN } from './dial.ts';
import { runPaced } from './pace.ts';

const RATE = 22050;
const SLICE = 10; // これだけ計算したら画面に譲る(ミリ秒)

/** 測った結果。count は 4 小節の音の数、bright は明るさ(無音なら null) */
export interface Heard {
  count: number;
  bright: number | null;
}

/** 高い成分の割合。無音なら null */
function measureBrightness(x: Float32Array): number | null {
  const all = x.reduce((n, v, i) => (i ? n + v * v : 0), 0);
  const edge = x.reduce((n, v, i) => (i ? n + (v - x[i - 1]) ** 2 : 0), 0);
  return all > 1e-6 ? Math.sqrt(edge / all) : null;
}

/** そのトラックだけを鳴らして、明るさと、4 小節の音の数を測る */
export async function listen(program: Program, name: string): Promise<Heard> {
  const count = program.listEvents(F(0), F(4), { all: true, curves: false }).filter(e => e.track === name).length;
  const { left } = await runPaced(renderSteps(program.isolate(name), { bars: TURN, sampleRate: RATE, tail: 0 }), SLICE);
  return { count, bright: measureBrightness(left) };
}
