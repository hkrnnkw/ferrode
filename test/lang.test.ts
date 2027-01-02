import { test } from 'node:test';
import assert from 'node:assert/strict';
import { F } from '../src/core/fraction.ts';
import { compile } from '../src/lang/compile.ts';
import { gap, holds, makeText } from './fuzz.ts';

const getError = (src: string) => {
  const { errors } = compile(src);
  assert.equal(errors.length, 1, JSON.stringify(errors.map(e => e.message)));
  return { msg: errors[0].message, text: src.slice(errors[0].from, errors[0].to) };
};

test('誤りは場所と直し方を伝える', () => {
  for (const [src, msg, text] of [
    ['a: bd | revv', /Did you mean "rev"/, 'revv'],
    ['a: bdd', /Did you mean "bd"/, 'bdd'],
    ['a: [bd', /is not closed/, '['],
    ['a: bd ]', /no opening bracket/, ']'],
    ['a: c d', /c4/, 'c'],
    ['a: bd | every 4 rev', /Wrap the transform/, 'r'],
    ['a: bd | duck b', /No track named/, 'b'],
    ['tempo 9999', /must be between/, '9999'],
    ['scale a mino', /"minor"/, 'mino'],
    ['kick x..x', /colon/, 'kick'],
    ['a: x..x*2', /wrap it in \[ \]/, '*'],
    ['synth z = saw(freq) | lpff(200)', /"lpf"/, 'lpff'],
    ['synth z = lpf(saw(freq))', /cut/, 'lpf'],
    ['synth z(gain=1) = saw(freq)', /cannot name/, 'gain'],
    ['a: bd | gain', /needs a value/, 'gain'],
  ] as const) {
    const e = getError(src);
    assert.match(e.msg, msg, src);
    assert.equal(e.text, text, src);
  }
});

test('誤りのある行だけ前の内容を引き継ぎ、ほかの行は更新される', () => {
  const v1 = compile('a: bd\nb: hh').program;
  const { program, errors } = compile('a: bd*\nb: hh*2', v1);
  assert.equal(errors.length, 1);
  const ev = program.listEvents(F(0), F(1));
  assert.deepEqual(
    ev.map(e => e.track),
    ['a', 'b', 'b'],
  );
  assert.equal(program.tracks.get('a')?.stale, true);
});

test('壊れた音色も前の定義で鳴り続ける', () => {
  const v1 = compile('synth z = sine(freq)\na: 0 | z').program;
  const { program } = compile('synth z = sine(\na: 0 1 | z', v1);
  assert.equal(program.listEvents(F(0), F(1)).length, 2);
});

test('日本語のトラック名・注釈・続きの行', () => {
  const { program, errors } = compile('# 題\n太鼓: x..x # 拍\n  | bd\n  | gain 0.5\n旋律: c#4 # 音');
  assert.deepEqual(errors, []);
  assert.deepEqual([...program.tracks.keys()], ['太鼓', '旋律']);
  assert.equal(program.listEvents(F(0), F(1)).at(-1)?.midi, 61);
});

test('位置情報は光らせる文字を正しく指す', () => {
  const src = 'a: bd [hh cp] | gain 0.5 1';
  const texts = compile(src)
    .program.listEvents(F(0), F(1))
    .map(e => e.loc.map(([f, t]) => src.slice(f, t)).join(' '));
  assert.deepEqual(texts, ['bd', 'hh', 'cp']);
});

test('どの object も持つ名前を書いても、ただの知らない名前として扱う', () => {
  for (const name of ['constructor', 'toString', '__proto__'])
    assert.match(getError(`a: 0 | ${name} 2`).msg, /No transform, sound, fx or parameter named/, name);
});

test('でたらめな入力でも LangError 以外で落ちない', async () => {
  const bits = [
    'a:',
    'bd',
    '[',
    ']',
    '<',
    '>',
    '{',
    '}',
    '*',
    '/',
    '3',
    '-',
    '.',
    '|',
    'every',
    'fast',
    '(',
    ')',
    ',',
    '?',
    '@',
    '!',
    '\n',
    ' ',
    'x..x',
    'synth',
    '=',
    'sine',
    '_',
    '0..4',
    '#',
    'song',
    'scene',
    'c4',
    '太鼓',
    '1/8',
    'duck',
    'arp',
    'saw',
    'constructor',
    '__proto__',
  ];
  await holds(20000, makeText(bits, 1, 9, gap), body => {
    compile('a:' + body).program.listEvents(F(0), F(1));
  });
});

test('修飾がとても長く続いても読める', () => {
  for (const mark of ['@1', '!1']) assert.deepEqual(compile(`a: bd${mark.repeat(20000)}`).errors, []);
});

test('深すぎる入れ子と長すぎる連なりは、その行だけの誤りになる', () => {
  const wrap = (n: number, open: string, close: string, core: string) => open.repeat(n) + core + close.repeat(n);
  const fails: [string, RegExp][] = [
    [`b: ${wrap(4000, '[', ']', 'x')}`, /nested/],
    [`b: ${'['.repeat(4000)}`, /nested/],
    [`b: bd${wrap(4000, ' | every 2 (rev', ')', '')}`, /nested/],
    [`b: bd${' | rev'.repeat(4000)}`, /chaining/],
    [`b: bd${'?'.repeat(4000)}`, /chaining/],
    [`b: bd${'*1'.repeat(4000)}`, /chaining/],
    // どれか一つでは上限に届かない組み合わせ
    [`b: ${wrap(20, '[', `]${'*1'.repeat(200)}`, 'x')}`, /chaining/],
    [`b: bd${'*1'.repeat(200)}${' | rev'.repeat(200)}`, /chaining/],
    [`b: bd${` | every 2 (${'rev | '.repeat(50)}rev)`.repeat(10)}`, /chaining/],
    [`synth s = ${wrap(4000, '(', ')', '1')}`, /nested/],
    [`synth s = ${'-'.repeat(4000)}freq`, /nested/],
    [`synth s = ${wrap(4000, 'sine(', ')', '1')}`, /nested/],
    [`synth s = 1${'+1'.repeat(6000)}`, /chaining/],
    [`synth s = 1${'*1'.repeat(6000)}`, /chaining/],
    [`synth s = saw(freq)${' | tanh'.repeat(6000)}`, /chaining/],
    [`synth s = ${wrap(20, '(', `${'+1'.repeat(200)})`, '1')}`, /chaining/],
  ];
  for (const [line, why] of fails) {
    const { errors, program } = compile(`a: bd\n${line}`);
    assert.equal(errors.length, 1, line.slice(0, 30));
    assert.match(errors[0].message, why);
    assert.ok(program.tracks.has('a'), 'ほかの行は鳴る');
  }
});

test('並んでいるだけなら、いくつあっても深いとは数えない', () => {
  for (const line of [
    `a: ${'[bd*2 sd?]*2 '.repeat(400)}`,
    `a: bd${' | every 2 (rev)'.repeat(100)}`,
    `synth s = ${Array.from({ length: 250 }, () => 'sine(freq*2)').join(' + ')}`,
    `synth s = ${Array.from({ length: 40 }, (_, i) => `v${i} = freq${'+t'.repeat(10)};`).join(' ')} sine(v0)`,
    `b: ${'['.repeat(90)}x${']'.repeat(90)}`,
  ])
    assert.deepEqual(compile(line).errors, [], line.slice(0, 30));
});
