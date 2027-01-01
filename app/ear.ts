// 案を、画面に出す前に裏で鳴らして聞く。磁石の置き場所は、ここで測った値で決まる

import { F } from '../src/core/fraction.ts';
import type { Program } from '../src/lang/program.ts';
import { renderSteps } from '../src/runtime/render.ts';
import { TURN } from './dial.ts';

const RATE = 22050;

/** 測った結果。count は 4 小節の音の数、bright は明るさ(無音なら null) */
export interface Heard {
  count: number;
  bright: number | null;
}

/** 少しずつ計算して、最後の値を返す。10ms ごとに画面へ手を返すので、操作は止まらない */
async function finish<T>(steps: Iterator<unknown, T, void>): Promise<T> {
  let s = steps.next();
  let at = performance.now();
  while (!s.done) {
    if (performance.now() - at > 10) {
      await new Promise(r => setTimeout(r));
      at = performance.now();
    }
    s = steps.next();
  }
  return s.value;
}

/** 高い成分の割合。無音なら null */
function brightness(x: Float32Array): number | null {
  let all = 0;
  let edge = 0;
  for (let i = 1; i < x.length; i++) {
    all += x[i] * x[i];
    edge += (x[i] - x[i - 1]) ** 2;
  }
  return all > 1e-6 ? Math.sqrt(edge / all) : null;
}

/** そのトラックだけを鳴らして、明るさと、4 小節の音の数を測る */
export async function listen(program: Program, name: string): Promise<Heard> {
  const count = program.events(F(0), F(4), { all: true, curves: false }).filter(e => e.track === name).length;
  const { left } = await finish(renderSteps(program.alone(name), { bars: TURN, sampleRate: RATE, tail: 0 }));
  return { count, bright: brightness(left) };
}
