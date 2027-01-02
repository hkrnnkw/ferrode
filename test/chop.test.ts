import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/lang/parser.ts';
import { compile } from '../src/lang/compile.ts';
import { type TrackSt, filterByType } from '../src/lang/syntax.ts';
import { type Slices, readChop, editChop, formatChop, regrid, listGrids } from '../app/chop.ts';

const parseTrack = (src: string): TrackSt => {
  const st = filterByType(parse(src).statements, 'track')[0];
  assert.ok(st, src);
  return st;
};
const parseSlices = (s: string): Slices =>
  s
    .trim()
    .split(' ')
    .map(x => (x === '.' ? null : { k: Number(x.split('*')[0]), roll: Number(x.split('*')[1] ?? 1) }));
const edit = (src: string, s: string) => {
  const e = editChop(src, parseTrack(src), parseSlices(s));
  return e ? src.slice(0, e[0]) + e[2] + src.slice(e[1]) : src;
};

test('帯の内容を、行の末尾の chop に書き戻す', () => {
  assert.equal(edit('a: x | bd', '0 . 2 3'), 'a: x | bd | chop 4 0 . 2 3');
  assert.equal(edit('a: x', '1 0'), 'a: x | chop 2 1 0');
  assert.equal(edit('a: x | bd # 注釈', '0 1*3'), 'a: x | bd | chop 2 0 1*3 # 注釈');
  assert.equal(edit('a: x\n  | bd\nb: x', '1 0'), 'a: x\n  | bd\n  | chop 2 1 0\nb: x');
  assert.equal(edit('a: x | chop 4 3 2 1 0 | bd', '0 . 2 3'), 'a: x | chop 4 0 . 2 3 | bd');
  // 元の順に戻ったら、chop ごと外す
  assert.equal(edit('a: x | bd | chop 4 0 . 2 3', '0 1 2 3'), 'a: x | bd');
  assert.equal(edit('a: x\n  | chop 2 1 0\n  | bd', '0 1'), 'a: x\n  | bd');
  assert.equal(edit('a: x | bd', '0 1 2 3'), 'a: x | bd');
});

test('書いた chop は読み戻せて、誤りにならない', () => {
  for (const s of ['0 . 2*3 1', '. . . .', '3 3 3 3*8']) {
    const src = edit('a: x x | bd', s);
    const back = readChop(parseTrack(src));
    assert.equal(formatChop(back!.slices!), `chop 4 ${s}`);
    assert.deepEqual(compile(src).errors, []);
  }
  for (const s of [
    'chop 4 <0 1> 1 2 3',
    'chop 4 0 1 2',
    'chop 4 0 1 2 9',
    'chop 4 0@2 1 2 3',
    'chop <4 8> 0 1 2 3',
    'chop 2 0 [1 0]',
  ])
    assert.equal(readChop(parseTrack(`a: x | ${s}`))?.slices, null, s);
});

test('刻みは拍子に合い、変えても並びが残る', () => {
  assert.deepEqual(
    [listGrids(4), listGrids(3), listGrids(3.5)],
    [
      [4, 8, 16],
      [3, 6, 12],
      [7, 14, 28],
    ],
  );
  assert.equal(formatChop(regrid(parseSlices('1 0'), 4)), 'chop 4 2 3 0 1');
  assert.equal(formatChop(regrid(regrid(parseSlices('3 . 1*2 0'), 16), 4)), 'chop 4 3 . 1*2 0');
});
