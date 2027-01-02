// 提供元の一覧から、曲作りに使えるモデルを入れ子に並べる。名前の番号は、どれも実在しないもの
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type Choice, type Listed, choices } from '../app/models.ts';

const of = (id: string, at = 0, name = '', fit = true): Listed => ({ id, name, at, fit });
const show = (c: Choice): string => (c.kids.length ? `${c.label}(${c.kids.map(show).join(', ')})` : c.label);
const tree = (service: string, list: Listed[]) => choices(service, list).map(show);
const ids = (list: Choice[]): string[] => list.flatMap(c => (c.kids.length ? ids(c.kids) : [c.id]));

test('曲作りに使えないものは出さない', () => {
  const bad = [
    'text-embedding-9',
    'tts-9',
    'gpt-realtime-9',
    'gpt-image-9',
    'gpt-99-pro',
    'gpt-99-codex',
    'gpt-99-latest',
  ];
  const list = [...bad, 'gpt-98-2027-01-01', 'gpt-98', 'gpt-97-2027-01-01'].map((id, at) => of(id, at));
  assert.deepEqual(
    ids(choices('openai', list)),
    ['gpt-98', 'gpt-97-2027-01-01'],
    '日付の付いた版は、付いていない名前がないときだけ',
  );
  const google = ['gemini-9-flash', 'gemini-10-flash', 'gemini-9-flash-tts', 'imagen-9', 'gemini-embedding-9'];
  assert.deepEqual(
    ids(
      choices(
        'google',
        google.map(id => of(id)),
      ),
    ),
    ['gemini-10-flash', 'gemini-9-flash'],
  );
  assert.deepEqual(ids(choices('anthropic', [of('a', 1), of('b', 2, '', false)])), ['a'], 'まもなく終わるものは除く');
});

test('系統ごとにまとめ、版の新しい順に並べる。系統どうしは、新しいものが出た順', () => {
  const list = [
    of('claude-haiku-7', 1, 'Claude Haiku 7'),
    of('claude-3-5-opus-20240101', 2, 'Claude 3.5 Opus'),
    of('claude-opus-7-20250101', 3, 'Claude Opus 7'),
    of('claude-haiku-8-1', 4, 'Claude Haiku 8.1'),
    of('claude-opus-7-2', 5, 'Claude Opus 7.2'),
    of('claude-new-1', 6, 'Claude New 1'),
  ];
  assert.deepEqual(tree('anthropic', list), [
    'Claude New 1', // 一つだけの系統は、開かせない
    'Claude Opus(Claude Opus 7.2, Claude Opus 7, Claude 3.5 Opus)',
    'Claude Haiku(Claude Haiku 8.1, Claude Haiku 7)',
  ]);
  const late = [of('m-9.9', 1), of('m-9.10', 1), of('m-9.2', 5)];
  assert.deepEqual(tree('other', late), ['m-9.10', 'm-9.9', 'm-9.2'], '出た順より版の順。系統が一つなら、すぐ並べる');
});

test('読める名前がなくても、大きさや日付の違いは同じ系統にまとめる', () => {
  const list = ['n2-90b', 'n2.5-7b-a1b-instruct', 'n2.5-max', 'n3-max-0901', 'o9', 'o8', 'x-4o'].map(id => of(id));
  assert.deepEqual(tree('other', list), [
    'o(o9, o8)',
    'x-4o',
    'n-max(n3-max-0901, n2.5-max)',
    'n(n2.5-7b-a1b-instruct, n2-90b)',
  ]);
});

test('OpenRouter は、先に会社で分ける', () => {
  const list = [
    of('zed/fox-1', 1, 'Zed: Fox 1'),
    of('zed/fox-2', 2, 'Zed: Fox 2 (free)'),
    of('zed/fox-2:batch', 2, 'Zed: Fox 2 (batch)'),
    of('zed/owl-1', 3, 'Owl 1'),
    of('~zed/latest', 9),
    of('openrouter/auto', 9),
    of('abc/x', 1),
  ];
  assert.deepEqual(tree('openrouter', list), ['abc(x)', 'Zed(Owl 1, Fox(Fox 2 (free), Fox 1))']);
});

test('会社の付く名前と付かない名前が混じれば、付かないものを包まずに先へ並べる', () => {
  const list = [of('hf.co/a/b', 9), of('owl3.2:latest', 1), of('fox3:8b', 2), of('fox2:8b', 1)];
  const got = choices('other', list);
  assert.deepEqual(got.map(show), ['fox(fox3:8b, fox2:8b)', 'owl3.2:latest', 'hf.co(a/b)']);
  assert.ok(got.every(c => c.label));
});

test('自分のサーバーと、知らない名前の提供元では、どれも除かない', () => {
  for (const service of ['other', 'constructor'])
    assert.deepEqual(ids(choices(service, [of('tts-1', 1), of('b', 2)])), ['b', 'tts-1']);
  assert.deepEqual(choices('other', []), []);
});
