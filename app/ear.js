// 案を、画面に出す前に裏で鳴らして聞く。磁石の置き場所は、ここで測った値で決まる

import { F } from '../src/core/fraction.js';
import { renderSteps } from '../src/runtime/render.js';
import { TURN } from './dial.js';

const RATE = 22050;

/** name のトラックだけが鳴る曲。ミックスの設定は外し、もとの曲には触らない */
function only(program, name) {
  const track = program.tracks.get(name);
  const route = { ...track.route, to: null, sends: [], duck: null };
  return Object.assign(Object.create(Object.getPrototypeOf(program)), program, {
    _controls: undefined,
    song: null,
    anySolo: false,
    order: [name],
    tracks: new Map([[name, { ...track, mute: false, solo: false, route }]]),
  });
}

/** 少しずつ計算して、最後の値を返す。10ms ごとに画面へ手を返すので、操作は止まらない */
async function finish(steps) {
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
function brightness(x) {
  let all = 0;
  let edge = 0;
  for (let i = 1; i < x.length; i++) {
    all += x[i] * x[i];
    edge += (x[i] - x[i - 1]) ** 2;
  }
  return all > 1e-6 ? Math.sqrt(edge / all) : null;
}

/** そのトラックだけを鳴らして、明るさと、4 小節の音の数を測る */
export async function listen(program, name) {
  const count = program.events(F(0), F(4), { all: true, curves: false }).filter(e => e.track === name).length;
  const { left } = await finish(renderSteps(only(program, name), { bars: TURN, sampleRate: RATE, tail: 0 }));
  return { count, bright: brightness(left) };
}
