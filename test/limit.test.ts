// 一行で画面を固められるような曲でも、決まった量で計算をやめて、どこが多すぎるかを知らせる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { F } from '../src/core/fraction.ts';
import { meter } from '../src/core/meter.ts';
import { analyze, complete, describe, look } from '../src/lang/assist.ts';
import { compile } from '../src/lang/compile.ts';
import { MOST } from '../src/lang/load.ts';
import { render } from '../src/runtime/render.ts';

const said = (src: string) => analyze(src).errors.map(e => e.message);
const lines = (n: number, line: (i: number) => string) => Array.from({ length: n }, (_, i) => line(i)).join('\n');

test('1 小節に鳴らせるのは 4096 音まで', () => {
  assert.equal(MOST, 4096);
  const { program, errors } = compile(`k: x*${MOST} | bd`);
  assert.deepEqual(errors, []);
  assert.equal(program.events(F(7), F(8)).length, MOST);
  const over = compile(`k: x*${MOST + 1} | bd`);
  assert.equal(over.program.tracks.size, 0);
  const [e] = over.errors;
  assert.equal(e.message, 'k has too many notes in bar 1. A track can play up to 4096 in one bar');
  assert.deepEqual([e.from, e.to, e.owner], [0, 1, 'k']);
});

test('終わらない計算になる書き方は、どれも誤りになる', () => {
  const big = 1_000_000_000;
  for (const line of [
    `x*${big}`,
    `x | fast ${big}`,
    `x | ply ${big}`,
    `0 | arp up ${big}`,
    `x | beat x*${big}`,
    `x | off 1/8 (fast ${big})`,
    `x | toward 0.5 (x*${big})`,
    `<x x x*${big}>`,
    `x | every 4 (fast ${big})`,
    `0${' | chord 8'.repeat(8)}`,
    `x${' | jux (rev)'.repeat(30)}`,
    `x${' | off 1/8 (add 1)'.repeat(30)}`,
  ])
    assert.match(said(`k: ${line}`)[0] ?? '', /^k has too many notes in bar \d\./, line);
  assert.match(said(`k: x(1,${big})`)[0], /^\(hits, steps\) goes up to 4096 steps$/);
  for (const line of ['[[[x!256]!256]!256]!256', '[[0..255]!256]!256', 'x!256 '.repeat(100), '. '.repeat(20000)])
    assert.match(said(`k: ${line}`)[0] ?? '', /^A line goes up to 16384 steps/, line.slice(0, 40));
});

test('多すぎる行だけを止め、前の版とほかのトラックは鳴らし続ける', () => {
  const was = compile('k: x | bd\nh: x*4 | hh').program;
  const { program, errors } = compile('k: x*999999999 | bd\nh: x*8 | hh', was);
  assert.equal(errors.length, 1);
  const count = (name: string) => program.events(F(0), F(1)).filter(e => e.track === name).length;
  assert.deepEqual([count('k'), count('h')], [1, 8]);
  // 前の版があって注意も調べるときに、写しの多い行をたどらない
  assert.equal(analyze('k: [[[x!256]!256]!256]!256', was).errors.length, 1);
});

test('先の小節だけ多すぎれば、そこを休みにして知らせる', () => {
  const src = 'k: x*<1 1 1 1 1 1000000000> | bd\nh: x | hh';
  const { program, errors } = compile(src);
  assert.deepEqual(errors, []);
  const full: string[] = [];
  const onFull = (t: string) => void full.push(t);
  const counts = Array.from({ length: 7 }, (_, c) => program.events(F(c), F(c + 1), { onFull }).length);
  assert.deepEqual(counts, [2, 2, 2, 2, 2, 1, 2]);
  assert.deepEqual(full, ['k']);
  // 小節をまたいで、まとめて調べても同じ
  assert.equal(program.events(F(0), F(7)).length, 13);
  // 鳴らないトラックのことは、知らせない
  compile(`-${src}`).program.events(F(0), F(7), { all: true, onFull });
  assert.deepEqual(full, ['k']);
  const heard = new Set<string>();
  render(compile(`tempo 400\n${src}`).program, { bars: 6, sampleRate: 8000, tail: 0, onFull: t => heard.add(t) });
  assert.deepEqual([...heard], ['k']);
});

test('トラックを何千並べても、調べる量は曲全体で決まっている', () => {
  const many = analyze(lines(2000, i => `t${i}: x*1000000000 | bd`));
  assert.equal(many.errors.length, 2000);
  assert.equal(many.program.tracks.size, 0);
  const full = said(lines(200, i => `t${i}: x*4000 | bd`));
  assert.ok(full.length && full.every(m => m === 'This tune has too many notes to play together'));
  // ふつうの大きさなら、数が多くても止めない
  assert.deepEqual(said(lines(300, i => `t${i}: x*16 | bd`)), []);
});

test('動く値も、決まった量で計算をやめる', () => {
  const { program, errors } = compile(lines(40, i => `t${i}: x | level [0!128 1]!120`));
  assert.deepEqual(errors, []);
  program.config(F(3));
  for (let c = 0; c < 4; c++) program.automation(F(c), F(c + 1));
  // 軽いものは、これまでどおり動く
  const moved = compile('k: x | level 0 1').program.automation(F(0), F(1));
  assert.deepEqual(
    moved.map(m => [m.cycle.valueOf() + 0, m.v]),
    [
      [0, 0],
      [0.5, 1],
    ],
  );
});

test('とても長い言葉でも、手助けが止まらない', () => {
  const long = 'a'.repeat(50000);
  const src = `${long}: x\nk: x | duck ${long}b\nj: x | ${long}`;
  const a = look(analyze(src), null);
  for (const pos of [0, 25000, long.length, src.length]) {
    describe(a, pos);
    complete(a, pos);
  }
  assert.equal(a.errors.length, 2);
});

test('量は、入れ子にすると外側からも減る', () => {
  const seen: boolean[] = [];
  const all = meter.within(10, () => {
    seen.push(meter.within(5, () => meter.spend(6)));
    seen.push(meter.within(100, () => meter.spend(4)));
    seen.push(meter.dry);
    seen.push(meter.within(100, () => meter.spend(2)));
    seen.push(meter.dry);
  });
  assert.deepEqual([all, ...seen], [true, false, true, false, false, true]);
  assert.equal(
    meter.within(3, () => meter.spend(NaN)),
    false,
  );
  assert.throws(
    () =>
      meter.within(3, () => {
        throw new RangeError('other');
      }),
    RangeError,
  );
  meter.spend(1e9); // 外では数えない
  assert.equal(meter.dry, false);
});

test('長くつなげた fn・import・バスで落ちない', () => {
  const fns = lines(3000, i => (i < 2999 ? `fn f${i}(a) = f${i + 1}(a)` : `fn f${i}(a) = a`));
  assert.match(said(`${fns}\nsynth q = f0(freq)\nk: 0 | q`)[0], /^Functions call each other more than 100 deep$/);
  const files = (n: number) =>
    new Map(
      Array.from({ length: n }, (_, i): [string, string] => [
        `f${i}`,
        i < n - 1 ? `import f${i + 1}\nsynth s${i} = sin(freq)` : 'synth z = sin(freq)',
      ]),
    );
  assert.deepEqual(compile('import f0\nk: 0 | s0', null, files(90)).errors, []);
  const deep = analyze('import f0\nk: 0 | s0', null, files(2000));
  assert.ok(deep.errors.some(e => e.message === 'Files import each other more than 100 deep'));
  const bus = lines(5000, i => `b${i}: in${i < 4999 ? ` | to b${i + 1}` : ''}`);
  const { program, errors } = compile(bus);
  assert.deepEqual(errors, []);
  assert.deepEqual([program.order.length, program.order.at(0), program.order.at(-1)], [5000, 'b0', 'b4999']);
});

test('打ち間違いや取り込みがいくら多くても、調べ終える', () => {
  const typos = said(lines(4000, i => `track${i}: x | duck trakk${i}`));
  assert.equal(typos.length, 4000);
  assert.equal(typos[0], 'No track named "trakk0". Did you mean "track0"?');
  const files = new Map(Array.from({ length: 2000 }, (_, i) => [`d/f${i}`, `synth s${i} = sin(freq)`] as const));
  assert.equal(said('import d')[0], 'There is no file "d"');
  assert.ok(
    compile(
      lines(5000, () => 'import d'),
      null,
      files,
    ).errors.some(e => e.message.endsWith('too many names in all')),
  );
  const big = `fn big(a) = ${Array.from({ length: 240 }, () => 'sin(a)').join(' + ')}`;
  const synths = (n: number) => `${big}\n${lines(n, i => `synth s${i} = big(freq) + big(freq) + big(freq)`)}`;
  assert.deepEqual(said(synths(300)), []);
  assert.match(said(synths(4000)).at(-1) ?? '', /^The sounds, fx and functions are too large in all$/);
  assert.deepEqual(said(synths(300)), [], '次に調べるときは、また初めから数える');
});
