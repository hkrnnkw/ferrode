import { test } from 'node:test';
import assert from 'node:assert/strict';
import { F } from '../src/core/fraction.ts';
import { compile } from '../src/lang/compile.ts';
import type { Sounding } from '../src/lang/program.ts';
import { convertDegreeToMidi, SCALES } from '../src/lang/scales.ts';

/** 最初のトラックの音を [時刻, 値] の列にする */
const run = <T = number>(
  src: string,
  from = 0,
  to = 1,
  f: (e: Sounding) => T = e => e.midi as T,
): [at: number, value: T][] => {
  const { program, errors } = compile(src);
  assert.deepEqual(
    errors.map(e => e.message),
    [],
  );
  return program
    .listEvents(F(from), F(to))
    .map((e): [number, T] => [e.cycle.valueOf(), f(e)])
    .sort((a, b) => a[0] - b[0] || Number(a[1]) - Number(b[1]));
};
/** 途中で動く引数の、値の並び */
const getCurve = (e: Sounding, name: string): number[] => {
  const v = e.p[name];
  assert.ok(Array.isArray(v), `${name} が動いていない`);
  return v;
};
const listTimes = (src: string, from?: number, to?: number) => run(src, from, to).map(x => x[0]);
const listNotes = (src: string, from?: number, to?: number) => run(src, from, to).map(x => x[1]);
const checkNear = (a: number[], b: number[]) => {
  assert.equal(a.length, b.length, `${a} / ${b}`);
  a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-9, `${a} / ${b}`));
};

test('並び・休符・伸ばし・入れ子', () => {
  checkNear(listTimes('a: bd . bd bd'), [0, 0.5, 0.75]);
  checkNear(listTimes('a: bd [bd bd]'), [0, 0.5, 0.75]);
  assert.deepEqual(
    run('a: 0 _ _ 1', 0, 1, e => e.dur),
    [
      [0, 0.75],
      [0.75, 0.25],
    ],
  );
  checkNear(listTimes('a: bd@3 bd'), [0, 0.75]);
  checkNear(listTimes('a: bd!3 .'), [0, 0.25, 0.5]);
  checkNear(listTimes('a: x..x x.x.'), [0, 3 / 8, 4 / 8, 6 / 8]);
});

test('繰り返し・均等割り・重ね', () => {
  checkNear(listTimes('a: bd*4'), [0, 0.25, 0.5, 0.75]);
  checkNear(listTimes('a: bd(3,8)'), [0, 3 / 8, 6 / 8]);
  checkNear(listTimes('a: bd(5,8)').length ? listTimes('a: bd(5,8)') : [], [0, 2 / 8, 3 / 8, 5 / 8, 6 / 8]);
  assert.equal(listTimes('a: [bd, hh*2]').length, 3);
  assert.deepEqual(listNotes('a: 0..3 | scale c'), [60, 62, 64, 65]);
});

test('小節ごとの交代は重みと入れ子の交代も守る', () => {
  assert.deepEqual(listNotes('a: <0 1 2> | scale c chromatic', 0, 4), [60, 61, 62, 60]);
  assert.deepEqual(listNotes('a: <0 <1 2>> | scale c chromatic', 0, 4), [60, 61, 60, 62]);
  assert.deepEqual(listTimes('a: <bd@3 .>', 0, 8), [0, 4]);
  assert.deepEqual(listNotes('a: 0*<1 2>', 0, 2).length, 3);
});

test('変換', () => {
  assert.deepEqual(listNotes('a: 0 1 2 3 | rev | scale c chromatic'), [63, 62, 61, 60]);
  checkNear(listTimes('a: bd | fast 2'), [0, 0.5]);
  checkNear(listTimes('a: bd | every 4 (fast 2)', 0, 4), [0, 1, 2, 3, 3.5]);
  checkNear(listTimes('a: bd | copy 1/8 (add 2)'), [0, 0.125]);
  checkNear(listTimes('a: bd*2 | roll 2'), [0, 0.25, 0.5, 0.75]);
  checkNear(listTimes('a: bd*4 | swing 0.5 4'), [0, 0.25 + 0.125, 0.5, 0.75 + 0.125]);
  checkNear(listTimes('a: 0 | rhythm x..x..x.'), [0, 3 / 8, 6 / 8]);
  checkNear(listTimes('a: bd*4 | mask 1 0'), [0, 0.25]);
});

test('grid は歩幅を固定し、長さの違う並びをずらして回す', () => {
  checkNear(listTimes('a: bd . . | grid 4', 0, 3), [0, 0.75, 1.5, 2.25]);
});

test('複数の小節にまたがる音を刻んでも重複しない', () => {
  assert.equal(listTimes('a: 0/2 | roll 4', 0, 2).length, 4);
  assert.equal(listTimes('a: 0/2 | chord 3 | arp up 8', 0, 2).length, 16);
  assert.equal(listTimes('a: 0/2 | roll 32 | swing 0.3', 0, 2).length, 32);
});

test('maybe は選んだ音だけを変え、元の音と重ならない', () => {
  const src = 'a: 0*4 | maybe 0.5 (roll 3)';
  const { program } = compile(src);
  const evs = program.listEvents(F(0), F(32)).sort((a, b) => a.cycle.valueOf() - b.cycle.valueOf());
  evs.slice(1).forEach((e, i) => assert.ok(evs[i].cycle.valueOf() + evs[i].dur <= e.cycle.valueOf() + 1e-9));
  assert.ok(evs.length > 128 && evs.length < 384, String(evs.length));
  assert.equal(listTimes('a: 0*4 | maybe <0 1> (roll 2)', 0, 2).length, 12);
});

test('和音・分散和音・音階', () => {
  assert.deepEqual(listNotes('a: 0 | chord 3 | scale c'), [60, 64, 67]);
  assert.deepEqual(listNotes('a: 0 | add 0,2,4 | scale c'), [60, 64, 67]);
  assert.deepEqual(listNotes('a: 0 | chord 3 | arp up 4 | scale c'), [60, 64, 67, 60]);
  assert.deepEqual(listNotes('a: c4 eb4 f#4 a3'), [60, 63, 66, 57]);
  assert.equal(convertDegreeToMidi(-1, { root: 60, steps: SCALES.major, name: 'major' }), 59);
  assert.equal(convertDegreeToMidi(7, { root: 60, steps: SCALES.major, name: 'major' }), 72);
});

test('パラメータは音の途中でも動く', () => {
  const { program } = compile('a: 0 | cut 100 200 | pluck\nb: 0 | cut sine(0,1)\nc: 0*2 | cut 100 200');
  const [a, b, c1, c2] = program.listEvents(F(0), F(1));
  assert.equal(getCurve(a, 'cut')[0], 100);
  assert.equal(getCurve(a, 'cut').at(-1), 200);
  assert.ok(getCurve(b, 'cut').length > 16);
  assert.equal(c1.p.cut, 100);
  assert.equal(c2.p.cut, 200);
});

test('乱数は決定的で、小節ごとに変わる', () => {
  const src = 'a: {0 1 2 3 4 5 6 7}*8 | prob 0.7';
  assert.deepEqual(run(src, 0, 4), run(src, 0, 4));
  assert.notDeepEqual(listNotes(src, 0, 1), listNotes(src, 1, 2));
  const hits = listTimes('a: bd*16 | prob 0.5', 0, 64).length / 1024;
  assert.ok(hits > 0.42 && hits < 0.58, String(hits));
});

test('細かく区切って問い合わせても結果は同じ', () => {
  const src = `a: <0 [3 5]>*3 {1 2} 4(3,8) | every 3 (rev | add 2) | copy 1/6 (add 4) | swing 0.3 8 | roll <1 2>`;
  const whole = run(src, 0, 6);
  const { program } = compile(src);
  const parts: [number, number][] = [];
  for (let i = 0; i < 6 * 97; i++)
    parts.push(...program.listEvents(F(i, 97), F(i + 1, 97)).map((e): [number, number] => [e.cycle.valueOf(), e.midi]));
  assert.deepEqual(
    parts.sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    whole,
  );
});

test('場面と曲の構成・ミュート・ソロ', () => {
  const src = 'k: bd\nh: hh\nscene a = k\nscene b = all -k\nsong a@2 b';
  const { program, errors } = compile(src);
  assert.equal(errors.length, 0);
  assert.equal(program.songBars, 3);
  assert.deepEqual(
    [0, 1, 2, 3].map(c =>
      program
        .listEvents(F(c), F(c + 1))
        .map(e => e.track)
        .join(),
    ),
    ['k', 'k', 'h', 'k'],
  );
  assert.deepEqual(
    compile('-k: bd\nh: hh')
      .program.listEvents(F(0), F(1))
      .map(e => e.track),
    ['h'],
  );
  assert.deepEqual(
    compile('!k: bd\nh: hh')
      .program.listEvents(F(0), F(1))
      .map(e => e.track),
    ['k'],
  );
});

test('chop は小節を切り分けて並べ替える', () => {
  checkNear(listTimes('a: x..x..x. | bd | chop 8 0 1 2 3 4 5 6 7'), listTimes('a: x..x..x. | bd'));
  checkNear(listTimes('a: x..x..x. | bd | chop 8 0 1 2 . 4 5 6 7'), [0, 6 / 8]);
  checkNear(listTimes('a: x..x..x. | bd | chop 8 3 1 2 0 4 5 6 7'), [0, 3 / 8, 6 / 8]);
  checkNear(listTimes('a: x..x..x. | bd | chop 8 . 0 . . 3 . . .'), [1 / 8, 4 / 8]);
  assert.deepEqual(listNotes('a: 0 1 2 3 | scale c chromatic | chop 4 3 2 1 0'), [63, 62, 61, 60]);
  // 連打: 一つの断片を縮めてくり返す
  checkNear(listTimes('a: x... | bd | chop 4 0*3 . . .'), [0, 1 / 12, 2 / 12]);
  assert.deepEqual(
    run('a: 0 | chop 4 0 0*2 . .', 0, 1, e => e.dur),
    [
      [0, 0.25],
      [0.25, 0.125],
      [0.375, 0.125],
    ],
  );
});

test('chop は、元の順に並ぶ所では音を切らない', () => {
  assert.deepEqual(
    run('a: 0 | chop 4 0 1 2 3', 0, 1, e => e.dur),
    [[0, 1]],
  );
  assert.deepEqual(
    run('a: 0 | chop 4 0 1 . 3', 0, 1, e => e.dur),
    [
      [0, 0.5],
      [0.75, 0.25],
    ],
  );
  assert.deepEqual(
    run('a: 0/3 | chop 4 0 1 2 3', 0, 6, e => e.dur),
    [
      [0, 3],
      [3, 3],
    ],
  );
  assert.deepEqual(
    run('a: 0/2 | chop 4 . 1 2 3', 0, 2, e => e.dur),
    [
      [0.25, 0.75],
      [1.25, 0.75],
    ],
  );
  assert.deepEqual(
    run('a: 0 | chop 4 2 3 0 1', 0, 1, e => e.dur),
    [
      [0, 0.5],
      [0.5, 0.5],
    ],
  );
  // 番号は小節ごとに替えられる。細かく分けて問い合わせても、同じ音は一度だけ
  const src = 'a: 0 2 _ 4 | chop 8 <0 4> 1 2*2 3 4 5 . 7';
  const { program } = compile(src);
  const all = program.listEvents(F(0), F(4)).length;
  assert.equal(
    Array.from({ length: 4 * 48 }, (_, i) => program.listEvents(F(i, 48), F(i + 1, 48)).length).reduce((x, y) => x + y),
    all,
  );
});

test('chop した音は、引数の動きも切り取った所のものになる', () => {
  const { program, errors } = compile('a: 0 | gain saw(0, 1, 1) | chop 2 1 0');
  assert.deepEqual(errors, []);
  const g = program.listEvents(F(0), F(1)).map(e => getCurve(e, 'gain'));
  assert.ok(Math.abs(g[0][0] - 0.5) < 0.02 && g[0].at(-1)! > 0.95, String(g[0]));
  assert.ok(g[1][0] < 0.02 && g[1].at(-1)! < 0.5);
});

test('toward は、弱い拍から順にもう一つの並びへ入れ替わる', () => {
  const makeSrc = (a: number | string) => `a: 0*16 | bd | toward ${a} (7*16 | sd)`;
  const findSwapped = (a: number | string) =>
    run(makeSrc(a), 0, 2, e => e.synth.name)
      .filter(x => x[1] === 'sd')
      .map(x => x[0]);
  assert.equal(findSwapped(0).length, 0);
  assert.equal(findSwapped(1).length, 32);
  let was: number[] = [];
  for (const a of [0.1, 0.3, 0.5, 0.7, 0.9, 0.99]) {
    const now = findSwapped(a);
    assert.ok(
      was.every(t => now.includes(t)),
      `${a} で戻った音がある`,
    );
    assert.ok(now.length > was.length || a === 0.99);
    assert.equal(run(makeSrc(a), 0, 2).length, 32);
    was = now;
  }
  assert.ok(!findSwapped(0.85).includes(0)); // 小節の頭は最後まで残る
  // 1 まで寄せると、その並びだけを書いたのと同じになる。乱数も含めて
  const b = '{0 2 4}*8 | acid cut=drift(200, 900) | prob 0.6';
  const makeKey = (e: Sounding) => [e.cycle.valueOf(), e.midi, e.synth.id, JSON.stringify(e.p)].join();
  const listEvs = (s: string) => {
    const { program, errors } = compile(s);
    assert.deepEqual(errors, []);
    return program.listEvents(F(0), F(8)).map(makeKey).sort();
  };
  assert.deepEqual(listEvs(`a: 0 {1 2} | pad | toward 1 (${b})`), listEvs(`a: ${b}`));
  assert.ok(findSwapped('saw(0, 1, 2)').every(t => t > 0.05));
  // 休みから寄せれば、音が一つずつ入ってくる
  assert.ok(
    listTimes('a: . | toward 0.5 (x*16 | hh)').length < 14 && listTimes('a: . | toward 0.5 (x*16 | hh)').length > 2,
  );
  for (const [s, m] of [
    ['a: 0 | toward 0.5 0 3', /in \( \)/],
    ['a: 0 | toward 0.5 (0 | hall)', /directly on a track/],
    ['a: 0 | toward (0)', /needs|belong/],
    ['a: 0 | toward bd (0)', /amount from 0 to 1/],
  ] as const)
    assert.match(compile(s).errors[0]?.message ?? '', m, s);
});
