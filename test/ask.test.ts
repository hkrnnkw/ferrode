import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  type Take,
  type Where,
  readTakes,
  placeTake,
  splice,
  checkTake,
  findLine,
  buildPrompt,
  lean,
} from '../app/ask.ts';
import { listChanges, follow } from '../app/editor.ts';

const put = (src: string, t: Pick<Take, 'name' | 'code'>, w?: Where) => splice(src, placeTake(src, t, w));
const makeTake = (name: string, code: string) => ({ name, code });

test('流れてくる途中では、書き終わった行だけを読む', () => {
  const a = '{"note":"low","code":"a: 0 1\\n  | pluck"}';
  const b = '{"note":"x","code":"a: 2"}';
  assert.deepEqual(readTakes(`${a}\n${b.slice(0, 9)}`), [{ note: 'low', code: 'a: 0 1\n  | pluck' }]);
  assert.equal(readTakes(`\`\`\`json\n${a},\n${b}\n\`\`\``, true).length, 2);
  assert.deepEqual(readTakes('Sure! {broken}\n{"note":1}\n', true), []);
});

test('変奏は同じ行に入り、消音の印と注釈は残る', () => {
  assert.equal(put('-a: x | bd # 注釈\nb: x', makeTake('a', 'a: x x | sd')), '-a: x x | sd # 注釈\nb: x');
  assert.equal(put('a: x\n  | bd\n\nb: x', makeTake('a', 'a: x')), 'a: x\n\nb: x');
  assert.equal(findLine('a: x | bd # 注釈', 'a'), 'a: x | bd');
});

test('新しいパートは最後のトラックの次か、注文の注釈の次に入り、いまの場面でも鳴る', () => {
  const c = makeTake('c', 'c: 0 | pad');
  assert.equal(
    put('a: x | bd\n\nscene s = a\nsong s@4\n', c, { scene: 's' }),
    'a: x | bd\nc: 0 | pad\n\nscene s = a c\nsong s@4\n',
  );
  assert.equal(put('scene s = a\na: x | bd # n\n', c, { scene: 's' }), 'scene s = a c\na: x | bd # n\nc: 0 | pad\n');
  assert.equal(put('a: x\nscene s = all -a', c, { scene: 's' }), 'a: x\nc: 0 | pad\nscene s = all -a');
  assert.equal(put('# pad\na: x', c, { after: 5 }), '# pad\nc: 0 | pad\na: x');
  assert.equal(put('', c), 'c: 0 | pad');
});

test('誤りのあるテイク、鳴らないテイク、余計な文のあるテイクは通さない', () => {
  const src = 'a: x x | bd\nb: 0 | pluck';
  const checkCode = (code: string, name: string | null = 'b') => checkTake(src, { code, note: '' }, { name });
  assert.equal(checkCode('b: 0 2 | pluck')?.code, 'b: 0 2 | pluck');
  assert.equal(checkCode('!b: 0 2 | pluck # hi')?.code, 'b: 0 2 | pluck');
  for (const c of ['b: 0 | plukc', 'b: . .', 'c: 0', 'b: 0\ntempo 90', 'hello', 'b: in | hall'])
    assert.equal(checkCode(c), null, c);
  assert.equal(checkCode('a: 0', null), null); // 新しいパートの名前が、もうある
  assert.equal(checkCode('c: 0 | pad', null)?.name, 'c');
});

test('頼む文面に、曲と注文が入る', () => {
  const p = buildPrompt({ src: 'a: x', brief: 'dub chord' });
  assert.match(p, /a: x/);
  assert.match(p, /"dub chord"/);
  assert.match(p, /reese\(cut=/);
  assert.doesNotMatch(p, /undefined/);
});

test('文字の違いから、光らせる場所を割り出す', () => {
  const a = 'k: x\nm: 0 1\nh: x\n';
  const b = 'k: x\n# new\nm: 0 1\nh: x x\n';
  const e = listChanges(a, b);
  const findAt = (s: string, t: string): [number, number] => [s.indexOf(t), s.indexOf(t) + t.length];
  assert.deepEqual(follow(findAt(a, '0 1'), e), findAt(b, '0 1'));
  assert.deepEqual(follow(findAt(a, 'k: x'), e), findAt(b, 'k: x'));
  assert.equal(follow([a.indexOf('h:'), a.indexOf('h:') + 4], e), null);
  assert.deepEqual(listChanges(a, a), []);
});

test('途中まで寄せた形は、鳴らせる文字になる', () => {
  const src = 'tempo 120\nbass: 0 3 | acid | cut 300\n  | hall 0.2 # 低音\nk: x*4 | bd';
  const line = findLine(src, 'bass')!;
  const pg = checkTake(src, { code: line, note: '' }, { name: 'bass' })!.program;
  const takes = [
    'bass: <[0 . 3 .]\n  [5 . 3 .]> | acid # 注釈\n  | cut 900 | send k 0.2 | hall 0.5',
    'bass: 7*8 | pluck',
  ].map(code => ({ name: 'bass', code, note: '' }));
  const plays = (text: string) => assert.ok(checkTake(src, { code: text, note: '' }, { name: 'bass' }), text);
  assert.equal(lean(line, takes, [0, 0], pg), line);
  assert.equal(lean(line, takes, [1, 0], pg), takes[0].code);
  const a = lean(line, takes, [0.4, 0], pg)!;
  const ab = lean(line, takes, [0.4, 0.2], pg)!;
  assert.equal(a, `${line}\n  | toward 0.4 (<[0 . 3 .] [5 . 3 .]> | acid | cut 900)`);
  plays(a);
  plays(ab);
  assert.equal(ab.match(/toward/g)?.length, 2);
  // 途中で採用してからまた寄せても、同じ文は増えず、割合だけが進む
  const again = lean(a, takes, [0.5, 0], pg)!;
  assert.equal(again, a.replace('0.4', '0.7'));
  plays(again);
  // 新しいパートは休みから寄せる。fx は外側に付く
  const part = lean(null, [{ name: 'bell', code: 'bell: x*8 | bell | hall 0.4' }], [0.5], pg)!;
  assert.equal(part, 'bell: .\n  | toward 0.5 (x*8 | bell) | hall 0.4');
  assert.ok(checkTake(src, { code: part, note: '' }));
});
