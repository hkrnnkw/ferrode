import { test } from 'node:test';
import assert from 'node:assert/strict';
import { F } from '../src/core/fraction.ts';
import { compile } from '../src/lang/compile.ts';
import { instantiate, BLOCK } from '../src/dsp/synth.ts';
import { render } from '../src/runtime/render.ts';
import * as fc from 'fast-check';
import { holds, makeText } from './fuzz.ts';

const SR = 48000;
/** 音色 z の生の出力を n サンプル。cuts はブロックを区切る位置 */
function renderRaw(src: string, n = 10, cuts = [BLOCK]): number[] {
  const { program, errors } = compile(src);
  assert.deepEqual(
    errors.map(e => e.message),
    [],
  );
  const voice = { base: 0, gate: 1e9, broken: false };
  const freq = new Float64Array(BLOCK).fill(440);
  const t = new Float64Array(BLOCK);
  const g = instantiate(program.synths.get('z')!.body, SR, voice, { freq, vel: new Float64Array(BLOCK).fill(1), t });
  for (const x of g.nodes) x.reset?.(1);
  const out: number[] = [];
  for (let age = 0, k = 0; age < n;) {
    const at = age % BLOCK;
    const to = Math.min(BLOCK, at + cuts[k++ % cuts.length]);
    voice.base = age - at;
    for (let i = at; i < to; i++) t[i] = (age + i - at) / SR;
    for (const x of g.nodes) x.run(at, to);
    out.push(...g.out.subarray(at, to));
    age += to - at;
  }
  return out.slice(0, n).map(v => Math.round(v * 1e9) / 1e9);
}
const getOnlyError = (src: string) => {
  const { errors } = compile(src);
  assert.equal(errors.length, 1, JSON.stringify(errors.map(e => e.message)));
  return errors[0].message;
};

// 次の 4 つは mimium-rs のテスト(counter / if_state / fb_and_stateful_call / delay_mem_same_fn)と同じ期待値
test('self は 1 サンプル前の結果で、最初は 0', () =>
  assert.deepEqual(renderRaw('synth z = self + 1', 5), [1, 2, 3, 4, 5]));
test('同じ fn でも、呼び出した箇所ごとに別の状態を持つ', () =>
  assert.deepEqual(renderRaw('fn up(on) = (self + 1) * on\nsynth z = up(1)*100 + up(0)', 4), [100, 200, 300, 400]));
test('self は、書いてある fn 自身の結果を指す', () =>
  assert.deepEqual(renderRaw('fn c = self + 1\nfn d = c + self\nsynth z = d', 5), [1, 3, 6, 10, 15]));
test('delay と prev', () => {
  assert.deepEqual(renderRaw('fn c = self + 1\nsynth z = delay(c, 2/sr)', 6), [0, 0, 1, 2, 3, 4]);
  assert.deepEqual(renderRaw('fn c = self + 1\nsynth z = prev(delay(c, 2/sr))', 6), [0, 0, 0, 1, 2, 3]);
  assert.deepEqual(renderRaw('fn c = self + 1\nsynth z = delay(c, 0)', 3), [1, 2, 3]);
  assert.deepEqual(renderRaw('fn c = self + 1\nsynth z = delay(c, 1.5/sr)', 5), [0, 0.5, 1.5, 2.5, 3.5]);
  assert.deepEqual(
    renderRaw('fn c = self + 1\nsynth z = delay(c, 99, 0.0001)', 10).slice(-2),
    [4.2, 5.2],
    '上限を超えたら上限で止まる',
  );
});
test('引数の中の self は、呼び出した側のもの', () =>
  assert.deepEqual(renderRaw('fn twice(x) = x*2\nsynth z = twice(self) + 1', 5), [1, 3, 7, 15, 31]));
test('途中の値の名前は、1 回だけ計算して使い回す', () =>
  assert.deepEqual(renderRaw('fn c = self + 1\nsynth z = v = c; w = v*10; v + w', 3), [11, 22, 33]));
test('入れ子の輪', () =>
  assert.deepEqual(renderRaw('fn lag(x, k) = self + (x - self)*k\nsynth z = lag(1 + self, 0.5)', 4), [0.5, 1, 1.5, 2]));

test('ブロックの区切り方で結果が変わらない', () => {
  const src =
    'fn lag(x, k) = self + (x - self)*k\nfn w(p) = noise*(t < 1/p) + lag(delay(self, 1/p - 1/sr, 0.05), 0.7)*0.99\nsynth z = w(freq) + allpass(saw(freq), 0.003) + comb(tri(90), 0.01) | dcblock | smooth(0.001) | amp(adsr(0.001, 0.01, 0.5, 0.1))';
  assert.deepEqual(renderRaw(src, 1000, [1]), renderRaw(src, 1000));
  assert.deepEqual(renderRaw(src, 1000, [37, 5, 64]), renderRaw(src, 1000));
});

test('allpass は全体のエネルギーを変えない', () => {
  const e = renderRaw('synth z = allpass((t < 0.5/sr), 0.001, 0.6)', 6000).reduce((a, v) => a + v * v, 0);
  assert.ok(Math.abs(e - 1) < 1e-3, String(e));
});
test('comb は指定した時間で 60dB 減る', () => {
  const x = renderRaw('synth z = comb((t < 0.5/sr), 0.01, 0.1)', 4900);
  assert.ok(Math.abs(x[480 * 10] - 0.001) < 1e-5, String(x[4800]));
});
test('標準の部品は fn で上書きできるが、標準の音色は影響を受けない', () => {
  const a = compile('a: 0 | pluck');
  const b = compile('fn lpf(x, cut, res=0) = x*0\na: 0 | pluck');
  assert.equal(a.program.synths.get('pluck')?.id, b.program.synths.get('pluck')?.id);
  assert.deepEqual(renderRaw('fn lpf(x, cut) = cut\nsynth z = saw(freq) | lpf(7)', 2), [7, 7]);
});

test('誤りの伝え方', () => {
  assert.match(getOnlyError('fn f(x) = f(x)'), /cannot call itself.*self/);
  assert.match(getOnlyError('fn f(x) = x * k'), /"k" is not defined/);
  assert.match(getOnlyError('fn f(x, k) = x*k\nsynth z = f(1)'), /missing "k": f\(x, k\)/);
  assert.match(getOnlyError('synth z(m=1) = delay(noise, 0.1, m)'), /plain number/);
  assert.match(getOnlyError('fn f(self) = 1'), /cannot be used as a name/);
  assert.match(getOnlyError('fn f(x) = a = x*2 a'), /needs a ";"/);
  assert.match(getOnlyError('synth z(a) = sine(a)'), /needs a default/);
  assert.match(getOnlyError('fn f(a, a) = a'), /twice/);
  const { errors } = compile('fn f(x) = g(x)\nfn g(x) = f(x)');
  assert.equal(errors.length, 2);
  assert.match(errors[0].message, /in a loop.*(f → g → f|g → f → g)/);
  const wide = Array.from({ length: 14 }, (_, i) => `fn f${i + 1}(x) = f${i}(x) + f${i}(x)`).join('\n');
  assert.match(compile(`fn f0(x) = x\n${wide}`).errors[0].message, /too large/);
});

test('書き損じた fn は前の定義で鳴り続け、直すと音色が新しくなる', () => {
  const makeSrc = (k: string) => `synth z = half(saw(freq))\nfn half(x) = x * ${k}\na: 0 | z`;
  const v1 = compile(makeSrc('0.5')).program;
  const bad = compile(makeSrc('('));
  const v2 = compile(makeSrc('0.25'), v1).program;
  assert.deepEqual(
    bad.errors
      .slice(0, 1)
      .concat(bad.errors.slice(2))
      .map(e => /has an error, so it cannot be used/.test(e.message)),
    [true, true],
    '連鎖した誤りは、原因が定義にあると伝える',
  );
  const kept = compile(makeSrc('('), v1);
  assert.equal(kept.errors.length, 1);
  assert.equal(kept.program.listEvents(F(0), F(1))[0].synth.id, v1.synths.get('z')?.id);
  assert.notEqual(v2.synths.get('z')?.id, v1.synths.get('z')?.id);
});

test('発散した音だけを止め、ほかの音は鳴り続ける', () => {
  const src = 'tempo 120\nbad: 0 | z\ngood: a4 | organ\nsynth z = self*1.5 + 1';
  const broken: string[] = [];
  const { left } = render(compile(src).program, { bars: 1, tail: 0, onBroken: t => broken.push(t) });
  assert.deepEqual(broken, ['bad']);
  assert.ok(left.every(Number.isFinite));
  assert.ok(left.slice(48000, 60000).some(v => Math.abs(v) > 0.05));
});

test('余韻の長さは、ブロックの途中から鳴り始めても変わらない', () => {
  for (const step of [0, 1, 3, 7]) {
    const src = `tempo 121\na: ${Array.from({ length: 32 }, (_, i) => (i === step ? 'x' : '.')).join(' ')} | bd | length 0.35`;
    const from = Math.round((step / 32) * (240 / 121) * SR);
    const { left } = render(compile(src).program, { bars: 1, tail: 0 });
    let last = from;
    for (let i = from; i < left.length; i++) if (Math.abs(left[i]) > 1e-4) last = i;
    assert.ok(Math.abs((last - from) / SR - 0.35) < 0.01, `${step}: ${(last - from) / SR}`);
  }
});

test('でたらめな fn と synth でも LangError 以外で落ちない', async () => {
  const bits = [
    'self',
    'x',
    'k',
    '=',
    ';',
    '(',
    ')',
    ',',
    '+',
    '-',
    '*',
    '/',
    '|',
    '<',
    '1',
    '0.5',
    'f',
    'g',
    'lpf',
    'delay',
    'prev',
    'saw',
    'noise',
    'freq',
    'sine',
    '\n  ',
    'constructor',
    '__proto__',
  ];
  const body = makeText(bits, 1, 9);
  const source = fc.tuple(body, body, body).map(([f, g, z]) => `fn f(x, k=1) = ${f}\nfn g = ${g}\nsynth z = ${z}`);
  await holds(20000, source, src => {
    const z = compile(src).program.synths.get('z');
    if (!z) return;
    const zero = new Float64Array(BLOCK);
    const g = instantiate(z.body, SR, { base: 0, gate: 10, broken: false }, { freq: zero, vel: zero, t: zero });
    for (const n of g.nodes) {
      n.reset?.(1);
      n.run(0, 8);
      n.getTail?.(0);
    }
  });
});
