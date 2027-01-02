import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splice } from '../app/ask.ts';
import { copyName, duplicate, remove, tracksIn } from '../app/lane.ts';
import { EXAMPLES } from '../examples/index.ts';
import { compile } from '../src/lang/compile.ts';

const twice = (src: string, name: string, copy: string) => {
  const e = duplicate(src, name, copy);
  return e && splice(src, e);
};
const without = (src: string, name: string) => {
  const e = remove(src, name);
  return e && splice(src, e);
};

test('複製の名前は、空いている次の番号にする', () => {
  assert.equal(copyName('kick', new Set(['kick'])), 'kick2');
  assert.equal(copyName('kick', new Set(['kick', 'kick2'])), 'kick3');
  assert.equal(copyName('mel2', new Set(['mel2'])), 'mel3');
  assert.equal(copyName('鈴', new Set(['鈴'])), '鈴2');
});

test('すぐ下に写し、元の名前がある場面にも入れる', () => {
  assert.equal(twice('a: x | bd # 注釈\nb: x', 'a', 'a2'), 'a: x | bd # 注釈\na2: x | bd # 注釈\nb: x');
  assert.equal(twice('-a: x\n  | bd\n\nb: x', 'a', 'a2'), '-a: x\n  | bd\n-a2: x\n  | bd\n\nb: x');
  assert.equal(
    twice('scene p = a b\na: x\nb: x\nscene q = all -a', 'a', 'a2'),
    'scene p = a a2 b\na: x\na2: x\nb: x\nscene q = all -a -a2',
  );
  assert.equal(twice('b: x', 'a', 'a2'), null);
});

test('文と、残すと誤りになる名前を消す', () => {
  assert.equal(without('a: x\nb: x', 'a'), 'b: x');
  assert.equal(without('a: x\nb: x', 'b'), 'a: x');
  assert.equal(without('a: x', 'a'), '');
  assert.equal(without('a: x\n\n!b: x\n  | bd # 注釈\n\nc: x\n', 'b'), 'a: x\n\nc: x\n');
  assert.equal(without('# 太鼓\na: x\n\nb: x', 'a'), '# 太鼓\n\nb: x');
  assert.equal(without('a: [x\nb: x', 'a'), 'b: x', '書き損じた文');
  assert.equal(
    without('a: x\nb: 0 | duck a 0.5 0.2 | gain 0.5\nc: 0\n  | duck a # 沈む\nscene p = a b\nscene q = all -a', 'a'),
    'b: 0 | gain 0.5\nc: 0 # 沈む\nscene p = b\nscene q = all',
  );
  assert.equal(without('a: x\na: x x\nscene p = a', 'a'), 'a: x x\nscene p = a', '同じ名前が残る');
  assert.equal(without('b: x', 'a'), null);
});

test('曲例のどのトラックも、複製と削除で誤りが出ない', () => {
  for (const { name, code, files = {} } of EXAMPLES) {
    const errors = (src: string) => compile(src, null, new Map(Object.entries(files))).errors.map(e => e.message);
    const { tracks } = compile(code, null, new Map(Object.entries(files))).program;
    for (const t of tracks.values()) {
      if (t.bus) continue;
      const copy = copyName(t.name, new Set(tracksIn(code)));
      const more = twice(code, t.name, copy);
      assert.ok(more);
      assert.deepEqual(errors(more), [], `${name}: ${t.name} を複製`);
      assert.equal(without(more, copy), code, `${name}: 複製を消すと元に戻る`);
      assert.deepEqual(errors(without(code, t.name) ?? ''), [], `${name}: ${t.name} を削除`);
    }
  }
});
