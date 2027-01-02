import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/lang/compile.ts';
import type { EngineEvent } from '../src/dsp/protocol.ts';
import { Transport } from '../src/runtime/transport.ts';
import { makeBlock } from '../app/loop.ts';

const SR = 48000;
const compileProgram = (src: string) => compile(src).program;
const SONG = 'tempo 240\na: <0 1 2 3 4 5 6 7> | pluck\n'; // 1 小節 1 秒。何小節目が鳴ったかが高さで分かる
/** 0.05 秒ずつ予定しながら sec 秒まで進める。plan: [[秒, する事], ...] */
function run(t: Transport, sec: number, plan: [at: number, act: (t: Transport) => void][] = []): EngineEvent[] {
  const out: EngineEvent[] = [];
  for (let i = 0; i <= Math.round(sec * 20); i++) {
    const now = i / 20;
    while (plan.length && plan[0][0] <= now + 1e-9) plan.shift()?.[1](t);
    out.push(...t.schedule(now).msg.events);
  }
  return out;
}
const scale = [0, 2, 4, 5, 7, 9, 11, 12];
const listBars = (evs: EngineEvent[]) =>
  evs
    .filter(e => 'freq' in e)
    .map(e => [Math.round((e.at / SR) * 1000) / 1000, scale.indexOf(Math.round(12 * Math.log2(e.freq / 261.6256)))]);

test('繰り返しは、始めから範囲の頭で鳴り、隙間なく戻る', () => {
  const t = new Transport(compileProgram(SONG), SR, 0, [2, 4]);
  assert.deepEqual(listBars(run(t, 4.5)), [
    [0, 2],
    [1, 3],
    [2, 2],
    [3, 3],
    [4, 2],
  ]);
  assert.equal(t.getHeard(3.25).pos, 3.25);
  assert.equal(t.getHeard(4.25).pos, 2.25);
});

test('音が届くまでは、始める位置にいる', () => {
  assert.equal(new Transport(compileProgram(SONG), SR, 0.12).getHeard(0).pos, 0);
  assert.equal(new Transport(compileProgram(SONG), SR, 0.12, [1, 3]).getHeard(0).pos, 1);
});

test('範囲の中で繰り返しを始めると、音を切らずに続く', () => {
  const t = new Transport(compileProgram(SONG), SR);
  const evs = run(t, 6.5, [
    [1.5, t => t.setLoop([1, 3])],
    [5.5, t => t.setLoop(null)],
  ]);
  assert.deepEqual(listBars(evs), [
    [0, 0],
    [1, 1],
    [2, 2],
    [3, 1],
    [4, 2],
    [5, 1],
    [6, 2],
  ]);
  assert.equal(evs.filter(e => e.cfg).length, 3); // 始めの 1 回と、頭へ戻った 2 回だけ
});

test('範囲の外からは、次の小節の頭で移る。外すと、いる所から先へ進む', () => {
  const t = new Transport(compileProgram(SONG), SR);
  assert.deepEqual(
    listBars(
      run(t, 6.5, [
        [0.5, t => t.setLoop([4, 5])],
        [3.5, t => t.setLoop(null)],
      ]),
    ),
    [
      [0, 0],
      [1, 4],
      [2, 4],
      [3, 4],
      [4, 5],
      [5, 6],
      [6, 7],
    ],
  );
});

test('待っている間に取り消した移動は起こらない', () => {
  const t = new Transport(compileProgram(SONG), SR);
  assert.deepEqual(
    listBars(
      run(t, 2.5, [
        [0.5, t => t.setLoop([4, 5])],
        [0.7, t => t.setLoop(null)],
      ]),
    ),
    [
      [0, 0],
      [1, 1],
      [2, 2],
    ],
  );
});

test('繰り返しながら差し替えられ、差し替えを待つ間に繰り返しを変えても失われない', () => {
  const other = compileProgram('tempo 240\nb: <7 6 5 4 3 2 1 0> | pluck\n');
  const t = new Transport(compileProgram(SONG), SR, 0, [0, 2]);
  assert.deepEqual(listBars(run(t, 4.5, [[1.5, t => assert.equal(t.swap(other).valueOf(), 0)]])), [
    [0, 0],
    [1, 1],
    [2, 7],
    [3, 6],
    [4, 7],
  ]);
  const u = new Transport(compileProgram(SONG), SR);
  assert.deepEqual(
    listBars(
      run(u, 3.5, [
        [0.3, t => t.swap(other)],
        [0.6, t => t.setLoop([5, 6])],
      ]),
    ),
    [
      [0, 0],
      [1, 2],
      [2, 2],
      [3, 2],
    ],
  );
  const v = new Transport(compileProgram(SONG), SR); // 小節の途中の差し替えは、移る前にも効く
  assert.deepEqual(
    listBars(
      run(v, 2.5, [
        [0.3, t => t.setLoop([5, 6])],
        [0.6, t => t.swap(other, 'now')],
      ]),
    ),
    [
      [0, 0],
      [1, 2],
      [2, 2],
    ],
  );
});

test('頭へ戻ると、動く値も頭の値に戻る', () => {
  const t = new Transport(compileProgram('tempo 240\na: 0 | pluck | level <0.1 0.2 0.3 0.4>\n'), SR, 0, [0, 2]);
  const lv = run(t, 3.5)
    .map(e => [e.at / SR, e.cfg ? e.cfg.channels[0].level : e.auto?.v])
    .filter(([, v]) => v !== undefined);
  assert.deepEqual([...new Set(lv.map(String))], ['0,0.1', '1,0.2', '2,0.1', '3,0.2']);
});

test('長さのボタンは、曲の区切りにそろえる', () =>
  assert.deepEqual(
    [makeBlock(6, 4), makeBlock(6, 1), makeBlock(9, 8), makeBlock(0, 2)],
    [
      [4, 8],
      [6, 7],
      [8, 16],
      [0, 2],
    ],
  ));
