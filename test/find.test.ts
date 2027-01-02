import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type Query, fillAll, landing, seek, wordAt } from '../app/seek.ts';

const SRC = 'kick: x... | bd\nKick2: bd*2 | gain 0.5\nabd: 太鼓 | bd\n';
const at = (q: Query, src = SRC) => seek(src, q)?.map(m => m.from) ?? null;
const swap = (q: Query, into: string, src = SRC) => fillAll(src, seek(src, q) ?? [], into, q.regex);

test('大文字と小文字、語の全体を選んで探す', () => {
  assert.deepEqual(at({ text: '' }), []);
  assert.deepEqual(at({ text: 'kick' }), [0, 16]);
  assert.deepEqual(at({ text: 'kick', exact: true }), [0]);
  assert.deepEqual(at({ text: 'kick', word: true }), [0]);
  assert.equal(at({ text: 'bd' })?.length, 4);
  assert.equal(at({ text: 'bd', word: true })?.length, 3);
  assert.deepEqual(at({ text: '鼓', word: true }), [], '日本語も語のうち');
  assert.deepEqual(at({ text: '| bd', word: true }, 'a| bd | bdx'), [1], '記号の側は、隣を問わない');
});

test('正規表現でなければ、記号もそのまま探す', () => {
  assert.deepEqual(at({ text: 'x...' }), [6]);
  assert.deepEqual(at({ text: '.*' }), []);
  for (const c of '.*+?^${}()|[]\\/-#&~') assert.deepEqual(at({ text: c }, `a${c}b`), [1], c);
});

test('正規表現。読めなければ null、長さのない一致は数えない', () => {
  assert.deepEqual(at({ text: '^\\w+(?=:)', regex: true }), [0, 16, 39]);
  assert.equal(at({ text: '(', regex: true }), null);
  assert.equal(at({ text: 'a)(?:b', regex: true, word: true }), null);
  assert.deepEqual(at({ text: 'z*', regex: true }), []);
  assert.deepEqual(at({ text: 'bd|cp', regex: true, word: true }, 'abd bd cp'), [4, 7]);
});

test('すべて置き換える', () => {
  assert.equal(swap({ text: 'bd', word: true }, 'cp'), SRC.replace(/\bbd\b/g, 'cp'));
  assert.equal(swap({ text: 'b' }, '$&\\n', 'abc'), 'a$&\\nc', 'ふつうの検索では、$ も \\ もただの文字');
  assert.equal(swap({ text: '(\\w)=(\\w)?', regex: true }, '$2:$1$$$&$9\\n', 'a=b c='), 'b:a$a=b$9\n :c$c=$9\n');
  assert.equal(swap({ text: 'none' }, 'x'), SRC);
});

test('カーソルのある言葉', () => {
  assert.equal(wordAt('kick: 太鼓', 2), 'kick');
  assert.equal(wordAt('kick: 太鼓', 4), 'kick');
  assert.equal(wordAt('kick: 太鼓', 5), '');
  assert.equal(wordAt('kick: 太鼓', 7), '太鼓');
});

test('すべて置き換えた後の、カーソルの行き先', () => {
  const list = seek('bd x bd y', { text: 'bd' }) ?? [];
  const to = (pos: number) => landing(pos, list, 'clap');
  assert.deepEqual([0, 1, 2, 3, 5, 7, 9].map(to), [0, 4, 4, 5, 7, 11, 13]);
});
