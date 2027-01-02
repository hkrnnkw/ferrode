import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/lang/compile.ts';
import { F } from '../src/core/fraction.ts';
import { pour, lean, makeWish } from '../app/ask.ts';
import { renderSteps } from '../src/runtime/render.ts';

const compileAt = (code: string, bar = 0) => {
  const r = compile(code);
  assert.deepEqual(
    r.errors.map(e => e.message),
    [],
    code,
  );
  return r.program
    .listEvents(F(bar), F(bar + 1))
    .map(e => e.cycle.sub(F(bar)).valueOf())
    .sort((a, b) => a - b);
};
const renderSound = (code: string) => {
  const it = renderSteps(compile(code).program, { bars: 1, sampleRate: 44100, tail: 0 });
  let s = it.next();
  while (!s.done) s = it.next();
  const x = s.value.left;
  let all = 0;
  let edge = 0;
  for (let i = 1; i < x.length; i++) {
    assert.ok(Number.isFinite(x[i]));
    all += x[i] ** 2;
    edge += (x[i] - x[i - 1]) ** 2;
  }
  return [Math.sqrt(edge / all), Math.sqrt(all / x.length)];
};

test('density: 少しずつ動かすと、音も一つずつ出入りする', () => {
  const line = 'a: 0 . 3 . 5 5 . 7 | acid';
  const own = compileAt(line);
  let last: number[] | null = null;
  for (let d = -1; d <= 1.001; d += 0.05) {
    const v = Math.round(d * 100) / 100;
    const now = v ? compileAt(`${line} | density ${v}`) : own;
    if (last)
      assert.ok(
        last.every(t => now.includes(t)),
        `${v}`,
      ); // 量を増やしたときに消える音はない
    if (v < 0) assert.ok(now.length >= 1 && now.every(t => own.includes(t)));
    else assert.ok(own.every(t => now.includes(t)));
    last = now;
  }
  assert.ok(compileAt(`${line} | density 1`).length > own.length * 2);
  assert.ok(compileAt(`${line} | density -0.4`).includes(0)); // 小節の頭は残る
  assert.deepEqual(compileAt(`${line} | density 0.6`, 3), compileAt(`${line} | density 0.6`, 3));
});
test('density: 長い音は、打ち直す所で切れる', () => {
  const r = compile('a: 0 | pad | density 0.5')
    .program.listEvents(F(0), F(1))
    .sort((a, b) => a.cycle.valueOf() - b.cycle.valueOf());
  assert.ok(r.length > 2);
});
// hh はもともと高い音ばかりなので、右へ引いてもほとんど変わらない
test('tilt: 左で暗く、右で明るい', () => {
  for (const line of ['a: 0 3 5 7 | acid', 'a: hh*8', 'a: x x x x | bd', 'a: [0,2,4] | keys']) {
    const [l, m, r] = [-0.7, 0, 0.7].map(v => renderSound(line + (v ? ` | tilt ${v}` : '')));
    assert.ok(l[0] < m[0] * 0.96 && r[0] > m[0] * (line.includes('hh') ? 0.9 : 1.05), `${line} ${l} ${m} ${r}`);
    for (const [, level] of [l, r]) assert.ok(level > m[1] * 0.35 && level < m[1] * 2.2, `${line} ${l} ${m} ${r}`); // 音が消えたり、跳ね上がったりしない
  }
});
test('円の位置は、文の末尾に数として残る', () => {
  assert.equal(pour('a: 0 3 | acid', 0, 0), 'a: 0 3 | acid');
  const one = pour('a: 0 3 | acid', -0.4, 0.3);
  assert.match(one, /\| density 0\.3 \| tilt -0\.4$/);
  assert.equal(compile(one).errors.length, 0);
  assert.equal(pour(one, 0.4, -0.3), 'a: 0 3 | acid'); // 引き戻せば元の文
  assert.match(pour(one, -0.9, 0), /density 0\.3 \| tilt -1$/);
  assert.equal(lean('a: 0 3 | acid', [], [], compile('a: 0 3 | acid').program, [-0.4, 0.3]), one);
});
test('頼み方は、円の位置と Strange から決まる', () => {
  assert.match(makeWish(-0.7, 0.3, 0.1), /darker.*70 of 100.*busier.*30 of 100.*Stay close/s);
  assert.match(makeWish(0, 0, 0.9), /^Vary .*Break an expectation/s);
});
test('toward: 二つの並びの拍がかみ合わなくても、途中で無音にならない', () => {
  const makeLine = (a: number) => `a: [. x]*4 | hh | swing 0.2 8 | toward ${a} (. x . x | cp)`;
  const clap = compileAt('a: . x . x | cp');
  let least = Infinity;
  for (let i = 0; i <= 20; i++) {
    const now = compileAt(makeLine(i / 20));
    const hats = now.filter(t => !clap.includes(t)).length;
    assert.ok(now.length > 0, `${i / 20}`);
    assert.ok(hats <= least, `${i / 20}`); // 元の音は、減る一方で戻らない
    least = hats;
  }
  assert.deepEqual(compileAt(makeLine(1)), clap);
  assert.equal(compileAt(makeLine(0)).length, 4);
  assert.deepEqual(compileAt('a: [. x]*4 | hh | toward 1 (. | cp)'), []); // 相手が無音なら、寄せきったときだけ無音
  assert.equal(compileAt('a: [. x]*4 | hh | toward 0.99 (. | cp)').length, 1);
  assert.deepEqual(compileAt('a: . | hh | toward 0.1 (x | cp)'), []); // 元が無音の所は、無音のまま
});
