import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeChange, compareWords } from '../app/draft.ts';
import { splice } from '../app/ask.ts';

const SRC = '# song\na: 0 3\n  | acid # low\n-b: x x | bd\n';
const see = (name: string, code: string, after: number | null = null) => {
  const c = makeChange(SRC, { name, code }, after);
  assert.ok(c);
  return { ...c, old: SRC.slice(c.from, c.at) };
};

test('足した行だけを出し、元の行は消さない', () => {
  const c = see('a', 'a: 0 3\n  | acid\n  | tilt 0.3');
  assert.deepEqual([c.old, c.was, c.now], ['', '', '  | tilt 0.3']);
  assert.ok(SRC.slice(0, c.at).endsWith('| acid'));
});
test('変わった行から先を差し替える', () => {
  const c = see('a', 'a: 0 3\n  | acid | tilt 0.3');
  assert.deepEqual([c.old, c.was, c.now], ['  | acid', '  | acid', '  | acid | tilt 0.3']);
  assert.equal(splice(SRC, [c.from, c.at, c.now]), SRC.replace('| acid', '| acid | tilt 0.3'));
});
test('減った行は、消えるとだけ分かる', () => {
  const c = see('a', 'a: 0 3');
  assert.deepEqual([c.old, c.now], ['  | acid', '']);
});
test('消音の印は残す。同じ文なら何も出さない', () => {
  assert.equal(see('b', 'b: x | bd').now, '-b: x | bd');
  assert.equal(makeChange(SRC, { name: 'b', code: 'b: x x | bd' }), null);
});
test('新しいパートは、差し込む所に出す', () => {
  assert.deepEqual(see('c', 'c: 0 | pad', 6), { from: 6, at: 6, was: '', now: 'c: 0 | pad', old: '' });
  assert.equal(makeChange('', { name: 'c', code: 'c: 0' })?.now, 'c: 0');
});
test('変わった語だけを新しいとみなし、つなげば元の文になる', () => {
  const now = 'a: <0 1> | rhythm xx.x\n  | gate 0.5';
  const parts = compareWords('a: <0 1> | rhythm x.xx\n  | gate 0.7', now);
  assert.equal(parts.map(p => p.text).join(''), now);
  assert.deepEqual(
    parts.filter(p => p.fresh).map(p => p.text.trim()),
    ['xx.x', '0.5'],
  );
});
