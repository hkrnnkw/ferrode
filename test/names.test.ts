// 名前を変えた言葉。前の名前でも同じ意味になる
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/lang/analyze.ts';
import { complete } from '../src/lang/complete.ts';
import { F } from '../src/core/fraction.ts';
import { describe } from '../src/lang/describe.ts';
import { RENAMED } from '../src/lang/names.ts';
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
    .warnings.filter(w => /now called/.test(w.message))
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
  ['scale a yo\na: 3', 'scale a ritsu\na: 3', ['yo']],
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

test('日本語の知らせと説明でも、いまの名前は訳さない', () => {
  for (const [old, now] of [...Object.values(RENAMED), { reso: 'squelch', repeat: 'feedback' }].flatMap(
    Object.entries,
  )) {
    assert.match(toJa(`${old} is now called ${now}. The old name still works`), new RegExp(`^${old} は ${now} という`));
    assert.match(toJa(`${old} is the old name of ${now}`), new RegExp(`^${old} は ${now} の前`));
  }
});
test('前の名前といまの名前が混ざっても、後ろに書いたほうが効く', () => {
  const body = ' | reso 0.5 | acid reso=0.2 | reso 0.8';
  for (const [src, want] of [
    [`a: 0${body}`, [0.8]],
    ['a: 0 | squelch 0.5 | acid reso=0.2 | squelch 0.8', [0.8]],
    ['a: 0*4 | maybe 0.5 (reso 0.1) | acid reso=0.9 | reso 0.3', [0.3]],
    ['a: 0 | acid squelch=0.3 | reso [. 0.5]', [0.5]],
  ] as const) {
    const sounds = analyze(src).program.listEvents(F(0), F(4));
    assert.deepEqual([...new Set(sounds.map(e => e.p.squelch))], want, src);
  }
  const { warnings } = analyze('a: 0 | acid squelch=0.3 | reso 0.5');
  assert.ok(warnings.some(w => w.message.startsWith('Overridden by reso')));
});
test('いまの名前で上書きしている曲では、前の名前を書き換えるよう勧めない', () => {
  for (const src of ['synth shaker = noise | amp(perc)\na: shk', 'fx pipe = in*2\na: 0 | tube'])
    assert.deepEqual(listTold(src), [], src);
});

test('いまの名前を自分の音色・fx・引数に付けると、誤りになる', () => {
  for (const src of [
    'synth roll = saw(freq)',
    'synth drift = saw(freq)',
    'synth s(gate=1) = saw(freq)*gate',
    'synth pipe = saw(freq)',
    'fx gate = in*2',
    'fx copy = in*2',
    'fx squelch = in*2',
    'fx shaker = in*2',
    // 前の名前も、使えるままなので空いていない
    'synth ply = saw(freq)',
    'synth s(len=1) = saw(freq)*len',
    'fx jux = in*2',
  ]) {
    const [e, ...more] = analyze(src).errors;
    assert.match(e?.message ?? '', /^"\w+" is already/, src);
    assert.match(toJa(e.message), /使えません/, src);
    assert.deepEqual(more, [], src);
  }
});
test('fn と標準の音色や fx は、いまの名前でも上書きできる', () => {
  for (const src of [
    'fn hold(x) = x*2\nsynth s = hold(saw(freq)) | amp(perc)\na: 0 | s',
    'synth shaker = noise | amp(perc)\na: shaker',
    'fx pipe = in*2\na: 0 | pipe',
  ]) {
    const { errors, warnings } = analyze(src);
    assert.deepEqual([...errors, ...warnings], [], src);
  }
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
});
