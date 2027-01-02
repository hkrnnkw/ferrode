// 名前を変えた言葉。前の名前でも同じ意味になり、自分で付けた名前とは取り違えない
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/lang/analyze.ts';
import { complete } from '../src/lang/complete.ts';
import { F } from '../src/core/fraction.ts';
import { describe } from '../src/lang/describe.ts';
import { toJa } from '../app/say.ts';

const listSounds = (src: string, files: Record<string, string> = {}) => {
  const a = analyze(src, null, new Map(Object.entries(files)));
  assert.deepEqual(
    a.errors.map(e => e.message),
    [],
    src,
  );
  return JSON.stringify([
    a.program
      .listEvents(F(0), F(4))
      .map(e => [e.cycle.valueOf(), e.dur, e.freq, e.vel, e.p, e.synth.params, e.synth.body]),
    a.program.getConfig(),
  ]);
};
const listTold = (src: string, files: Record<string, string> = {}) =>
  analyze(src, null, new Map(Object.entries(files)))
    .warnings.filter(w => /now called|also built in/.test(w.message))
    .map(w => `${src.slice(w.from, w.to)}: ${w.message.split('.')[0]}`);

const PAIRS: [old: string, now: string, names: string[]][] = [
  ['a: 0 2 | len 0.5', 'a: 0 2 | gate 0.5', ['len']],
  ['a: 0 2 | beat x..x', 'a: 0 2 | rhythm x..x', ['beat']],
  ['a: 0 2 | ply 3', 'a: 0 2 | roll 3', ['ply']],
  ['a: 0 2 | jux (ply 2)', 'a: 0 2 | sides (roll 2)', ['jux', 'ply']],
  ['a: 0 2 | off 1/8 (add 7)', 'a: 0 2 | copy 1/8 (add 7)', ['off']],
  ['a: 0 2 3 | step 8', 'a: 0 2 3 | grid 8', ['step']],
  ['a: perlin(0, 9)*4 | pan perlin(-1, 1)', 'a: drift(0, 9)*4 | pan drift(-1, 1)', ['perlin', 'perlin']],
  ['a: shk | pan 0.1', 'a: shaker | pan 0.1', ['shk']],
  ['a: x | shk length=0.2', 'a: x | shaker length=0.2', ['shk']],
  ['a: 0 | tube 0.5', 'a: 0 | pipe 0.5', ['tube']],
  ['a: 0 | tape 0.5 repeat=0.3', 'a: 0 | tape 0.5 feedback=0.3', ['repeat']],
  ['a: 0 | pingpong repeat=0.3', 'a: 0 | pingpong feedback=0.3', ['repeat']],
  ['a: 0 | acid reso=0.3', 'a: 0 | acid squelch=0.3', ['reso']],
  ['a: 0 | acid | reso 0.3', 'a: 0 | acid | squelch 0.3', ['reso']],
  ['scale a minorpenta\na: 3', 'scale a pentaminor\na: 3', ['minorpenta']],
  ['a: 3 | scale a minorpenta', 'a: 3 | scale a pentaminor', ['minorpenta']],
  [
    'synth s = sin(freq) + sqr(freq) + super(freq) + mem(sh(3)) | amp(perc)\na: 0 | s',
    'synth s = sine(freq) + square(freq) + supersaw(freq) + prev(hold(3)) | amp(perc)\na: 0 | s',
    ['sin', 'sqr', 'super', 'mem', 'sh'],
  ],
];
test('前の名前でも同じ音になり、いまの名前を知らせる', () => {
  for (const [old, now, names] of PAIRS) {
    assert.equal(listSounds(old), listSounds(now), old);
    assert.deepEqual(
      listTold(old).map(s => s.split(':')[0]),
      names,
      old,
    );
    assert.deepEqual(listTold(now), [], now);
  }
});

test('自分で付けた名前は、組み込みの新しい名前より先に選ばれる', () => {
  // [いまの名前を自分で使っている曲, ぶつからない名前で書いた同じ曲]
  const same: [mine: string, plain: string][] = [
    ['synth roll(k=1) = saw(freq*k)\na: 0 | roll k=2', 'synth zz(k=1) = saw(freq*k)\na: 0 | zz k=2'],
    ['synth copy = saw(freq)\na: copy copy | ply 2', 'synth zz = saw(freq)\na: zz zz | ply 2'],
    ['synth drift = saw(freq)\na: drift*2 | pan perlin(0, 1)', 'synth zz = saw(freq)\na: zz*2 | pan perlin(0, 1)'],
    ['fx gate(k=1) = in*k\na: 0 | gate 0.5 | len 0.5', 'fx zz(k=1) = in*k\na: 0 | zz 0.5 | len 0.5'],
    ['fx squelch(k=1) = in*k\na: 0 | acid reso=0.3 | squelch 0.5', 'fx zz(k=1) = in*k\na: 0 | acid reso=0.3 | zz 0.5'],
    ['synth squelch = saw(freq)\na: 0 | squelch', 'synth zz = saw(freq)\na: 0 | zz'],
    ['synth pipe = saw(freq)\na: 0 | pipe | tube', 'synth zz = saw(freq)\na: 0 | zz | tube'],
    ['fx shaker = in*2\na: shk | shaker', 'fx zz = in*2\na: shk | zz'],
    ['fn hold(x) = x*2\nsynth s = hold(sh(3))\na: 0 | s', 'fn zz(x) = x*2\nsynth s = zz(sh(3))\na: 0 | s'],
  ];
  const clean = (s: string) => s.replaceAll(/"(roll|copy|drift|gate|squelch|pipe|shaker|hold)([#"])/g, '"zz$2');
  const dropIds = (s: string) => s.replaceAll(/"id":"[^"]*"/g, '').replaceAll(/"name":"[^"]*"/g, '');
  for (const [mine, plain] of same)
    assert.equal(dropIds(clean(listSounds(mine))), dropIds(clean(listSounds(plain))), mine);
});
test('音色の引数の gate は、音の長さを変えない', () => {
  const src = 'synth s(gate=1) = saw(freq)*gate\na: 0 | s';
  const read = (line: string) => analyze(`${src}${line}`).program.listEvents(F(0), F(1))[0];
  assert.deepEqual([read(' | gate 0.3').dur, read(' | gate 0.3').p.gate], [1, 0.3]);
  assert.equal(read(' | len 0.5').dur, 0.5);
  assert.deepEqual(listTold(`${src} | len 0.5`), ['gate: gate is also built in']);
});
test('取り込んだ名前も、自分で付けた名前として扱う', () => {
  const lib = { lib: 'synth roll = saw(freq)\nfx copy = in*2' };
  const a = analyze('import lib\na: 0 | roll | ply 2 | copy', null, new Map(Object.entries(lib)));
  assert.deepEqual([...a.errors, ...a.warnings], []);
  assert.equal(a.program.listEvents(F(0), F(1)).length, 2);
  assert.equal(a.program.tracks.get('a')?.route.fx.length, 1);
  // 名前を選んで取り込めば、ほかは組み込みのまま
  const b = analyze('import copy from lib\na: 0 | roll 2 | copy', null, new Map(Object.entries(lib)));
  assert.equal(b.program.listEvents(F(0), F(1)).length, 2);
});

test('前の名前にも説明が出て、前の名前から候補を探せる', () => {
  for (const [src, word, title] of [
    ['a: 0 | len 0.5', 'len', /^gate/],
    ['a: 0 | tube', 'tube', /^pipe/],
    ['a: 0 | shk', 'shk', /^shaker/],
    ['a: 0 | acid reso=0.3', 'reso', /^squelch/],
    ['a: 0 | acid | reso 0.3', 'reso', /^squelch/],
    ['a: 0 | pan perlin(0, 1)', 'perlin', /^drift/],
    ['synth s = sqr(freq)', 'sqr', /^square/],
  ] as const) {
    const card = describe(analyze(src), src.indexOf(word));
    assert.match(card?.title ?? '', title, src);
    assert.equal(card?.note, `${word} is the old name of ${card?.title.match(/^\w+/)?.[0]}`, src);
    assert.match(toJa(card?.note ?? ''), /前の名前/);
  }
  for (const [src, label] of [
    ['a: 0 | len', 'gate'],
    ['a: 0 | jux', 'sides'],
    ['a: 0 | acid | reso', 'squelch'],
    ['synth s = sqr', 'square'],
  ] as const)
    assert.equal(complete(analyze(src), src.length)?.items[0].label, label, src);
  const mine = 'fx gate = in\na: 0 | pluck | ';
  const labels = complete(analyze(mine), mine.length)?.items.map(i => i.label) ?? [];
  assert.equal(labels.filter(l => l === 'gate').length, 1);
  assert.ok(labels.includes('len'));
});
