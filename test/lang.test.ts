import { test } from 'node:test';
import assert from 'node:assert/strict';
import { F } from '../src/core/fraction.ts';
import { compile } from '../src/lang/compile.ts';
import { gap, holds, text } from './fuzz.ts';

const err = (src: string) => {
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
    const e = err(src);
    assert.match(e.msg, msg, src);
    assert.equal(e.text, text, src);
  }
});

test('誤りのある行だけ前の内容を引き継ぎ、ほかの行は更新される', () => {
  const v1 = compile('a: bd\nb: hh').program;
  const { program, errors } = compile('a: bd*\nb: hh*2', v1);
  assert.equal(errors.length, 1);
  const ev = program.events(F(0), F(1));
  assert.deepEqual(
    ev.map(e => e.track),
    ['a', 'b', 'b'],
  );
  assert.equal(program.tracks.get('a')?.stale, true);
});

test('壊れた音色も前の定義で鳴り続ける', () => {
  const v1 = compile('synth z = sin(freq)\na: 0 | z').program;
  const { program } = compile('synth z = sin(\na: 0 1 | z', v1);
  assert.equal(program.events(F(0), F(1)).length, 2);
});

test('日本語のトラック名・注釈・続きの行', () => {
  const { program, errors } = compile('# 題\n太鼓: x..x # 拍\n  | bd\n  | gain 0.5\n旋律: c#4 # 音');
  assert.deepEqual(errors, []);
  assert.deepEqual([...program.tracks.keys()], ['太鼓', '旋律']);
  assert.equal(program.events(F(0), F(1)).at(-1)?.midi, 61);
});

test('位置情報は光らせる文字を正しく指す', () => {
  const src = 'a: bd [hh cp] | gain 0.5 1';
  const texts = compile(src)
    .program.events(F(0), F(1))
    .map(e => e.loc.map(([f, t]) => src.slice(f, t)).join(' '));
  assert.deepEqual(texts, ['bd', 'hh', 'cp']);
});

test('どの object も持つ名前を書いても、ただの知らない名前として扱う', () => {
  for (const name of ['constructor', 'toString', '__proto__'])
    assert.match(err(`a: 0 | ${name} 2`).msg, /No transform, sound, fx or parameter named/, name);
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
  await holds(20000, text(bits, 1, 9, gap), body => {
    compile('a:' + body).program.events(F(0), F(1));
  });
});

test('修飾がとても長く続いても読める', () => {
  for (const mark of ['@1', '!1']) assert.deepEqual(compile(`a: bd${mark.repeat(20000)}`).errors, []);
});

test('深すぎる入れ子と長すぎる連なりは、その行だけの誤りになる', () => {
  const long = (n: number): [string, string][] => [
    [`b: ${'['.repeat(n)}x${']'.repeat(n)}`, 'deep'],
    [`b: ${'['.repeat(n)}`, 'deep'],
    [`b: bd${' | every 2 (rev'.repeat(n)}${')'.repeat(n)}`, 'deep'],
    [`synth s = ${'('.repeat(n)}1${')'.repeat(n)}`, 'deep'],
    [`synth s = ${'-'.repeat(n)}freq`, 'deep'],
    [`synth s = ${'sin('.repeat(n)}1${')'.repeat(n)}`, 'deep'],
    [`b: bd${' | rev'.repeat(n)}`, 'transforms'],
    [`b: bd${'?'.repeat(n)}`, 'One note'],
    [`b: bd${'*1'.repeat(n)}`, 'One note'],
  ];
  for (const [line, why] of long(4000)) {
    const { errors, program } = compile(`a: bd\n${line}`);
    assert.equal(errors.length, 1, line.slice(0, 20));
    assert.match(errors[0].message, new RegExp(why));
    assert.ok(program.tracks.has('a'), 'ほかの行は鳴る');
  }
  for (const [line] of long(90).filter((_, i) => i !== 1))
    assert.deepEqual(compile(line).errors, [], line.slice(0, 20));
});
