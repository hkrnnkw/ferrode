// 一行で画面を固められるような曲でも、決まった量で計算をやめて、どこが多すぎるかを知らせる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { F, type Fraction } from '../src/core/fraction.ts';
import { meter } from '../src/core/meter.ts';
import { analyze, complete, describe, look } from '../src/lang/assist.ts';
import { compile, type Program } from '../src/lang/compile.ts';
import { MOST, Pool, WHOLE } from '../src/lang/load.ts';
import { LETTERS } from '../src/lang/parser.ts';
import { render } from '../src/runtime/render.ts';

const listErrors = (src: string) => analyze(src).errors.map(e => e.message);
const makeLines = (n: number, makeLine: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => makeLine(i)).join('\n');

test('1 小節に鳴らせるのは 4096 音まで', () => {
  assert.equal(MOST, 4096);
  const { program, errors } = compile(`k: x*${MOST} | bd`);
  assert.deepEqual(errors, []);
  assert.equal(program.listEvents(F(7), F(8)).length, MOST);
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
    `x | roll ${big}`,
    `0 | arp up ${big}`,
    `x | rhythm x*${big}`,
    `x | copy 1/8 (fast ${big})`,
    `x | toward 0.5 (x*${big})`,
    `<x x x*${big}>`,
    `x | every 4 (fast ${big})`,
    `0${' | chord 8'.repeat(8)}`,
    `x${' | sides (rev)'.repeat(30)}`,
    `x${' | copy 1/8 (add 1)'.repeat(30)}`,
  ])
    assert.match(listErrors(`k: ${line}`)[0] ?? '', /^k has too many notes in bar \d\./, line);
  assert.match(listErrors(`k: x(1,${big})`)[0], /^\(hits, steps\) goes up to 4096 steps$/);
  for (const line of ['[[[x!256]!256]!256]!256', '[[0..255]!256]!256', 'x!256 '.repeat(100), '. '.repeat(20000)])
    assert.match(listErrors(`k: ${line}`)[0] ?? '', /^A line goes up to 16384 steps/, line.slice(0, 40));
});

test('多すぎる行だけを止め、前の版とほかのトラックは鳴らし続ける', () => {
  const was = compile('k: x | bd\nh: x*4 | hh').program;
  const { program, errors } = compile('k: x*999999999 | bd\nh: x*8 | hh', was);
  assert.equal(errors.length, 1);
  const count = (name: string) => program.listEvents(F(0), F(1)).filter(e => e.track === name).length;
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
  const counts = Array.from({ length: 7 }, (_, c) => program.listEvents(F(c), F(c + 1), { onFull }).length);
  assert.deepEqual(counts, [2, 2, 2, 2, 2, 1, 2]);
  assert.deepEqual(full, ['k']);
  // 小節をまたいで、まとめて調べても同じ
  assert.equal(program.listEvents(F(0), F(7)).length, 13);
  // 鳴らないトラックのことは、知らせない
  compile(`-${src}`).program.listEvents(F(0), F(7), { all: true, onFull });
  assert.deepEqual(full, ['k']);
  const heard = new Set<string>();
  render(compile(`tempo 400\n${src}`).program, { bars: 6, sampleRate: 8000, tail: 0, onFull: t => heard.add(t) });
  assert.deepEqual([...heard], ['k']);
});

const HUGE = 1_000_000_000;
/** 小節 c で鳴る音の数をトラックごとに、鳴らせないトラックを full に */
const listHeard = (program: Program, b: Fraction, e: Fraction, all = false) => {
  const full: string[] = [];
  const notes = program.listEvents(b, e, { all, onFull: t => void full.push(t) });
  const count = [...Map.groupBy(notes, n => n.track)].map(([name, list]) => `${name} ${list.length}`);
  return { count, full };
};
/** 重いトラック 4 本と、軽いトラック 2 本 */
const makeCrowd = (heavy: string, mark = '') =>
  `${makeLines(4, i => `${mark}k${i}: ${heavy} | bd`)}\nh: x*4 | hh\nm: 0 2 4 6 | pluck`;

test('長い音を細かく刻んでも、鳴る音が少なければ止めない', () => {
  for (const [k, counts] of [
    [3, [3, 0, 0, 9]],
    [4, [3, 0, 0, 6]],
    [8, [3, 0, 0, 6]],
  ] as const) {
    const { program, errors } = compile(`k: 0,2,4 | slow ${k} | pad | chop 64 <[0..63]!3 [0..31 16..31 16..31]>`);
    assert.deepEqual(errors, []);
    assert.deepEqual(
      [0, 1, 2, 3].map(c => program.listEvents(F(c), F(c + 1)).length),
      counts,
      `slow ${k}`,
    );
  }
  for (const line of [
    '0 | slow 400 | pad | chop 7 [0..6, 0..6] | fast 2',
    '0,2,4 | slow 400 | pad | chop 4 [0..3, 0..3] | rev',
    '0 | slow 4000 | pad | chop 64 [0..63]',
  ])
    assert.deepEqual(listErrors(`k: ${line}`), [], line);
});

test('重いトラックが何本あっても、軽いトラックは鳴る', () => {
  const { program, errors } = compile(makeCrowd(`x*${HUGE}`));
  assert.deepEqual(
    errors.map(e => e.owner),
    ['k0', 'k1', 'k2', 'k3'],
  );
  assert.ok(errors.every(e => e.message.includes('has too many notes in bar 1')));
  assert.deepEqual(listHeard(program, F(0), F(1)), { count: ['h 4', 'm 4'], full: [] });
  const many = compile(`${makeLines(100, i => `k${i}: x*${HUGE} | bd`)}\nh: x*16 | hh`);
  assert.deepEqual([...many.program.tracks.keys()], ['h']);
});

test('先の小節で重くなるトラックも、ほかのトラックを止めない', () => {
  const heavy = `x*<1 1 1 1 ${HUGE}>`;
  const quiet = compile(makeCrowd(heavy, '-')).program;
  for (const _ of [1, 2]) assert.deepEqual(listHeard(quiet, F(4), F(5)), { count: ['h 4', 'm 4'], full: [] });
  const loud = { count: ['h 4', 'm 4'], full: ['k0', 'k1', 'k2', 'k3'] };
  for (const song of ['', '\nscene a = all\nsong a']) {
    const src = makeCrowd(heavy) + song;
    assert.deepEqual(listHeard(compile(src).program, F(4), F(5)), loud, 'まとめて調べる');
    // 先に一本ずつ調べておいても、結果は変わらない
    const early = compile(src).program;
    for (const t of early.tracks.values()) early.collectStarts(t, F(4), F(5), e => e);
    assert.deepEqual(listHeard(early, F(4), F(5)), loud, '先に調べておく');
    // 小節を分けて調べても、途中で止まったり鳴ったりしない
    const { program } = compile(src);
    for (let i = 0; i < 8; i++)
      assert.deepEqual(
        listHeard(program, F(32 + i, 8), F(33 + i, 8)),
        { ...loud, count: i % 2 ? [] : ['h 1', 'm 1'] },
        `${i + 1} つ目の区間`,
      );
  }
});

test('小節の途中で場面が変わっても、鳴るトラックが入れ替わる', () => {
  const { program, errors } = compile('a: x*8 | bd\nb: x*8 | hh\nscene p = a\nscene q = b\nsong p@1.5 q@0.5');
  assert.deepEqual(errors, []);
  assert.deepEqual(listHeard(program, F(0), F(1)).count, ['a 8']);
  assert.deepEqual(listHeard(program, F(1), F(2)).count, ['a 4', 'b 4']);
  assert.deepEqual(listHeard(program, F(3), F(4)).count, ['a 4', 'b 4']);
  const shown = program.listEvents(F(1), F(2), { all: true }).map(e => `${e.track} ${e.on}`);
  assert.deepEqual(
    [...Map.groupBy(shown, x => x)].map(([k, l]) => `${k} ${l.length}`),
    ['a true 4', 'a false 4', 'b false 4', 'b true 4'],
  );
});

test('音に付いた動く値が細かすぎる行も、その行だけを止めて知らせる', () => {
  for (const stage of [`lpf [200 400]*100000`, `lpf [200 400]*${HUGE}`, `gain [0.2 0.8]*${HUGE}`]) {
    const { program, errors } = compile(`k: x | bd | ${stage}\nh: x*4 | hh`);
    assert.deepEqual(
      errors.map(e => [e.owner, e.message]),
      [['k', 'The values in k move too finely to work out in bar 1']],
      stage,
    );
    assert.deepEqual(listHeard(program, F(0), F(1)), { count: ['h 4'], full: [] });
  }
  assert.deepEqual(listErrors('k: x | bd | lpf [200 400]*1000\nh: x*4 | hh'), []);
  const later = compile(`k: x*4 | bd | lpf <300 300 300 300 300 [200 400]*${HUGE}>\nh: x*4 | hh`);
  assert.deepEqual(later.errors, []);
  assert.deepEqual(listHeard(later.program, F(4), F(5)), { count: ['k 4', 'h 4'], full: [] });
  // 細かいのが小節の後ろだけでも、初めから休みにする
  for (let i = 0; i < 4; i++)
    assert.deepEqual(listHeard(later.program, F(20 + i, 4), F(21 + i, 4)), { count: ['h 1'], full: ['k'] });
});

test('トラックを何千並べても、調べる量は曲全体で決まっている', () => {
  const many = analyze(makeLines(2000, i => `t${i}: x*1000000000 | bd`));
  assert.equal(many.errors.length, 2000);
  assert.equal(many.program.tracks.size, 0);
  const full = listErrors(makeLines(200, i => `t${i}: x*4000 | bd`));
  assert.ok(full.length && full.every(m => m === 'This tune has too many notes to play together'));
  // ふつうの大きさなら、数が多くても止めない
  assert.deepEqual(listErrors(makeLines(300, i => `t${i}: x*16 | bd`)), []);
});

test('動く値も、決まった量で計算をやめる', () => {
  const { program, errors } = compile(makeLines(40, i => `t${i}: x | level [0!128 1]!120`));
  assert.deepEqual(errors, []);
  program.getConfig(F(3));
  for (let c = 0; c < 4; c++) program.listAutomation(F(c), F(c + 1));
  // 軽いものは、これまでどおり動く
  const moved = compile('k: x | level 0 1').program.listAutomation(F(0), F(1));
  assert.deepEqual(
    moved.map(m => [m.cycle.valueOf() + 0, m.v]),
    [
      [0, 0],
      [0.5, 1],
    ],
  );
  // 重い値が何本あっても、軽い値は動き続ける
  const mixed = compile(
    `${makeLines(6, i => `t${i}: x | level [${Array.from({ length: 1500 }, () => 0).join()}]`)}\nz: x | level 0 1`,
  ).program;
  for (let c = 0; c < 2; c++)
    assert.equal(mixed.listAutomation(F(c), F(c + 1)).filter(m => m.track === 'z').length, 2, `${c + 1} 小節目`);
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
  const all = meter.runWithin(10, () => {
    seen.push(meter.runWithin(5, () => meter.spend(6)));
    seen.push(meter.runWithin(100, () => meter.spend(4)));
    seen.push(meter.dry);
    seen.push(meter.runWithin(100, () => meter.spend(2)));
    seen.push(meter.dry);
  });
  assert.deepEqual([all, ...seen], [true, false, true, false, false, true]);
  assert.equal(
    meter.runWithin(3, () => meter.spend(NaN)),
    false,
  );
  assert.throws(
    () =>
      meter.runWithin(3, () => {
        throw new RangeError('other');
      }),
    RangeError,
  );
  meter.spend(1e9); // 外では数えない
  assert.equal(meter.dry, false);
});

test('等分した量は、ほかがどれだけ使っても残っている', () => {
  const pool = new Pool(4);
  const own = WHOLE / 4;
  const use = (n: number) => pool.run(() => meter.spend(n));
  assert.deepEqual([use(own + WHOLE), use(own), use(own + 1), use(own)], [true, true, false, true]);
  const fresh = new Pool(4);
  assert.throws(
    () =>
      fresh.run(() => {
        meter.spend(own + WHOLE);
        throw new RangeError('other');
      }),
    RangeError,
  );
  assert.equal(
    fresh.run(() => meter.spend(own + 1)),
    false,
    '誤りで終わっても、使った分は減る',
  );
});

test('長いファイルでも、長さに見合った時間で調べ終える', () => {
  const start = performance.now();
  const src = makeLines(9000, i => `# about ${i}\nfn f${i}(a) = a`);
  const { errors, words } = analyze(src);
  assert.deepEqual(errors, []);
  assert.deepEqual([words.fn.get('f8999')?.line, words.fn.get('f8999')?.doc], [18000, 'about 8999']);
  const files = new Map(Array.from({ length: 2000 }, (_, i) => [`d/f${i}`, `fn s${i}(a) = a`] as const));
  const names = Array.from({ length: 35_000 }, (_, i) => `s${i % 2000}`).join(', ');
  assert.deepEqual(analyze(`import ${names} from d\nsynth q = sine(s1(freq))\nk: 0 | q`, null, files).errors, []);
  assert.deepEqual(listErrors(makeLines(8000, i => `b${i}: in${i < 7999 ? ` | to b${i + 1}` : ''}`)), []);
  assert.ok(
    analyze('import d\nk: x | bd', null, new Map([['d', makeLines(120_000, () => ')')]])).errors.length > 100_000,
  );
  // ふだんは 1 秒ほど。長さの 2 乗で増える所があると 30 秒を超える
  assert.ok(performance.now() - start < 12_000, `${Math.round(performance.now() - start)} ms`);
});

test('長すぎるファイルは読まずに知らせ、鳴っている曲は止めない', () => {
  const was = compile('k: x | bd').program;
  const long = `k: x*2 | bd\n${'#'.repeat(LETTERS)}`;
  const message = `This file is too long. A file goes up to ${LETTERS} characters`;
  for (const prev of [null, was]) {
    const a = analyze(long, prev);
    assert.deepEqual(
      a.errors.map(e => e.message),
      [message],
    );
    assert.equal(a.program.listEvents(F(0), F(1)).length, prev ? 1 : 0);
  }
  assert.deepEqual(listErrors(long.slice(0, LETTERS)), []);
  const files = new Map(Array.from({ length: 5 }, (_, i) => [`f${i}`, `fn g${i}(a) = a\n${'#'.repeat(LETTERS - 99)}`]));
  const over = analyze(
    makeLines(5, i => `import f${i}`),
    null,
    files,
  ).errors;
  assert.deepEqual(
    over.map(e => [e.file, e.message]),
    [['f4', 'The files are too long in all']],
  );
});

test('長くつなげた fn・import・バスで落ちない', () => {
  const fns = makeLines(3000, i => (i < 2999 ? `fn f${i}(a) = f${i + 1}(a)` : `fn f${i}(a) = a`));
  assert.match(listErrors(`${fns}\nsynth q = f0(freq)\nk: 0 | q`)[0], /^Functions call each other more than 100 deep$/);
  const makeFiles = (n: number) =>
    new Map(
      Array.from({ length: n }, (_, i): [string, string] => [
        `f${i}`,
        i < n - 1 ? `import f${i + 1}\nsynth s${i} = sine(freq)` : 'synth z = sine(freq)',
      ]),
    );
  assert.deepEqual(compile('import f0\nk: 0 | s0', null, makeFiles(90)).errors, []);
  const deep = analyze('import f0\nk: 0 | s0', null, makeFiles(2000));
  assert.ok(deep.errors.some(e => e.message === 'Files import each other more than 100 deep'));
  const bus = makeLines(5000, i => `b${i}: in${i < 4999 ? ` | to b${i + 1}` : ''}`);
  const { program, errors } = compile(bus);
  assert.deepEqual(errors, []);
  assert.deepEqual([program.order.length, program.order.at(0), program.order.at(-1)], [5000, 'b0', 'b4999']);
});

test('打ち間違いや取り込みがいくら多くても、調べ終える', () => {
  const typos = listErrors(makeLines(4000, i => `track${i}: x | duck trakk${i}`));
  assert.equal(typos.length, 4000);
  assert.equal(typos[0], 'No track named "trakk0". Did you mean "track0"?');
  const files = new Map(Array.from({ length: 2000 }, (_, i) => [`d/f${i}`, `synth s${i} = sine(freq)`] as const));
  assert.equal(listErrors('import d')[0], 'There is no file "d"');
  assert.ok(
    compile(
      makeLines(5000, () => 'import d'),
      null,
      files,
    ).errors.some(e => e.message.endsWith('too many names in all')),
  );
  const big = `fn big(a) = ${Array.from({ length: 240 }, () => 'sine(a)').join(' + ')}`;
  const makeSynths = (n: number) => `${big}\n${makeLines(n, i => `synth s${i} = big(freq) + big(freq) + big(freq)`)}`;
  assert.deepEqual(listErrors(makeSynths(300)), []);
  assert.match(listErrors(makeSynths(4000)).at(-1) ?? '', /^The sounds, fx and functions are too large in all$/);
  assert.deepEqual(listErrors(makeSynths(300)), [], '次に調べるときは、また初めから数える');
});
