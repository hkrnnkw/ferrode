// 速さを測るので、ほかのテストと並べずに走らせる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../../src/lang/compile.ts';
import { render } from '../../src/runtime/render.ts';

const SR = 48000;

test('同時発音が多くても実時間に間に合う', () => {
  const src = Array.from(
    { length: 8 },
    (_, i) => `t${i}: 0..7 | chord 3 | pad | room 0.3 | echo 0.2 | lpf sine(300,3000,2)`,
  ).join('\n');
  const t0 = performance.now();
  const { program, errors } = compile(src);
  assert.deepEqual(errors, []);
  const x = render(program, { bars: 4, tail: 0, sampleRate: SR }).left;
  const took = (performance.now() - t0) / 1000;
  assert.ok(took < x.length / SR, `${took}s`);
  console.log(`  負荷試験: 64 音同時、実時間の ${(x.length / SR / took).toFixed(1)} 倍速`);
});
