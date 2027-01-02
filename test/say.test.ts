import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatKeys, toJa } from '../app/say.ts';
import { SHEET } from '../app/reference.ts';
import { EXAMPLES } from '../examples/index.ts';
import { PRELUDE } from '../src/lang/prelude.ts';
import { analyze } from '../src/lang/assist.ts';
import * as W from '../src/lang/words.ts';

const kana = /[\u3040-\u30ff\u4e00-\u9fff]/;
const lacks = (list: string[]) => list.filter(s => !kana.test(toJa(s)));

test('言葉の説明には、すべて日本語がある', () => {
  const texts: string[] = [];
  for (const t of Object.values(W))
    for (const v of Array.isArray(t) ? t : Object.values(t)) texts.push(Array.isArray(v) ? v[1] : v);
  assert.ok(texts.length > 100);
  assert.deepEqual(lacks(texts), []);
  assert.deepEqual(lacks([...PRELUDE.matchAll(/^# (.+)\n(?=(?:# .*\n)*(?:synth|fx) )/gm)].map(m => m[1])), []);
  assert.deepEqual(lacks([...SHEET.matchAll(/^  .+?  : (.+)$/gm)].map(m => m[1])), []);
  assert.deepEqual(lacks(EXAMPLES.map(x => x.about)), []);
});

test('誤りと注意は、中の名前を残して日本語になる', () => {
  const listSaid = (src: string) => {
    const a = analyze(src, null);
    return [...a.errors, ...a.warnings].map(e => toJa(e.message));
  };
  assert.deepEqual(listSaid('a: x | plucc'), [
    '「plucc」という変換・音色・fx・パラメータはありません。「pluck」のことですか?',
  ]);
  for (const src of [
    'a: x | bd | cut 3',
    'a: 0 | duck',
    'a: [0 1',
    'a: 0 | chop 4 9',
    'a: 0 | fast 1',
    'kick',
    'synth s(a) = saw(freq',
    'a: x | send b 0.3',
    'song a@4',
    'a: 0\na: 1',
    'a: x*5000',
    'a: x(1,5000)',
    'a: [x!256]!256',
  ])
    for (const m of listSaid(src)) assert.match(m, kana, src);
  assert.equal(toJa('my own comment'), 'my own comment');
  assert.equal(
    toJa('This looks like a key for A, so it was not sent to B'),
    'A のキーのようなので、B には送りませんでした',
  );
});

test('知らせに入る変換とパラメータの名前は、訳さない', () => {
  for (const name of Object.keys({ ...W.STAGE_WORDS, ...W.PARAM_WORDS }))
    assert.equal(
      toJa(`Overridden by ${name} later in the line, so this has no effect`).includes(`「${name}」`),
      true,
      name,
    );
});

test('Mac では、Ctrl を ⌘、Alt を ⌥ と書く', () => {
  assert.equal(formatKeys('Ctrl+K Ctrl+I', true), '⌘+K ⌘+I');
  assert.equal(formatKeys('Ctrl+Shift+.', true), '⌘+Shift+.');
  assert.equal(formatKeys('Alt+↑↓ or Alt+drag', true), '⌥+↑↓ or ⌥+drag');
  assert.equal(formatKeys('Ctrl+H', true), '⌘+⌥+F');
  assert.equal(formatKeys('Ctrl+Alt+Enter', true), '⌘+⌥+Enter');
  assert.equal(formatKeys('Ctrl+Space', true), 'Ctrl+Space');
  assert.equal(formatKeys('Ctrl+Enter', false), 'Ctrl+Enter');
});
