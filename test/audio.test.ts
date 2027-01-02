import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, builtinSynths } from '../src/lang/compile.ts';
import { render, encodeWav } from '../src/runtime/render.ts';
import { Transport } from '../src/runtime/transport.ts';

const SR = 48000;
const renderAudio = (src: string, bars = 1, tail = 0) => {
  const { program, errors } = compile(src);
  assert.deepEqual(
    errors.map(e => e.message),
    [],
  );
  return render(program, { bars, tail, sampleRate: SR }).left;
};
const findPeak = (x: Float32Array, a = 0, b = x.length) => {
  let m = 0;
  for (let i = a; i < b; i++) m = Math.max(m, Math.abs(x[i]));
  return m;
};
/** 自己相関による音の高さ */
const measurePitch = (x: Float32Array, a: number, n: number, lo: number, hi: number) => {
  const correlate = (lag: number) => {
    let s = 0;
    let p = 0;
    let q = 0;
    for (let i = a; i < a + n; i++) {
      s += x[i] * x[i + lag];
      p += x[i] ** 2;
      q += x[i + lag] ** 2;
    }
    return s / Math.sqrt(p * q);
  };
  const from = Math.floor(SR / hi);
  const to = Math.ceil(SR / lo);
  let best = from;
  for (let l = from; l <= to; l++) if (correlate(l) > correlate(best)) best = l;
  const [y0, y1, y2] = [correlate(best - 1), correlate(best), correlate(best + 1)];
  return SR / (best + (y0 - y2) / (2 * (y0 - 2 * y1 + y2)));
};

test('すべての標準音色が鳴り、発散せず、鳴り終わる', () => {
  for (const name of builtinSynths.keys()) {
    const x = renderAudio(`tempo 120\na: 0 . . . | ${name}`, 1, 4);
    assert.ok(x.every(Number.isFinite), name);
    assert.ok(findPeak(x) > 0.05, `${name} が小さすぎる ${findPeak(x)}`);
    assert.ok(findPeak(x, x.length - 1000) < 1e-3, `${name} が鳴り止まない`);
  }
});

test('音程が正しい(誤差 5 セント以内)', () => {
  for (const name of ['pluck', 'keys', 'organ', 'koto', 'sub']) {
    const f = measurePitch(renderAudio(`tempo 60\na: a3 | ${name} | gate 0.9`), 24000, 4096, 180, 260);
    assert.ok(Math.abs(1200 * Math.log2(f / 220)) < 5, `${name}: ${f}`);
  }
});

test('発音の時刻はサンプル単位で正確', () => {
  const x = renderAudio('tempo 120\na: . x | rim');
  assert.ok(findPeak(x, 0, SR) < 1e-9);
  assert.ok(findPeak(x, SR, SR + 200) > 0.05);
});

test('duck は相手が鳴ると音量を沈める', () => {
  const x = renderAudio('tempo 60\nk: bd . | gain 0\np: 0 | sub | duck k 1 0.5');
  assert.ok(findPeak(x, 2400, 4800) < findPeak(x, 72000, 96000) * 0.4);
});

test('音量を上げすぎても割れない', () =>
  assert.ok(findPeak(renderAudio('a: bd*4 | gain 20\nb: [0,2,4] | reese | gain 20')) <= 1));

test('差し替えは次の小節の頭で起こり、テンポが変わっても時間が飛ばない', () => {
  const t = new Transport(compile('tempo 120\na: bd*4').program, SR);
  const ev = [...t.schedule(1).shown];
  assert.equal(t.swap(compile('tempo 60\na: hh*4').program).valueOf(), 1);
  ev.push(...t.schedule(6).shown);
  assert.deepEqual(
    ev.map(e => e.sec),
    [0, 0.5, 1, 1.5, 2, 3, 4, 5],
  );
});

test('小節の途中で何度も差し替えても、最後のものだけが次の小節で鳴る', () => {
  const t = new Transport(compile('a: bd*4').program, SR);
  t.schedule(0.6);
  t.swap(compile('a: hh*4').program);
  t.swap(compile('b: cp*4').program);
  assert.deepEqual(
    t
      .schedule(2.6)
      .shown.map(e => e.track)
      .join(''),
    'aabb',
  );
});

test('WAV の見出しが正しい', () => {
  const w = encodeWav({ left: new Float32Array(10), right: new Float32Array(10) }, SR);
  assert.equal(w.length, 84);
  assert.equal(new TextDecoder().decode(w.slice(0, 4)), 'RIFF');
});
