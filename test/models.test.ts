// 提供元の一覧から、曲作りに使えるモデルを並べる。名前の番号は、どれも実在しないもの
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type Listed, choices } from '../app/models.ts';

const of = (id: string, at = 0, fit = true): Listed => ({ id, name: '', at, fit });
const ids = (service: string, list: Listed[]) => choices(service, list).map(m => m.id);

test('曲作りに使えないものは出さず、新しい順に並べる', () => {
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
    ids('openai', list),
    ['gpt-97-2027-01-01', 'gpt-98'],
    '日付の付いた版は、付いていない名前がないときだけ',
  );
  const google = ['gemini-9-flash', 'gemini-10-flash', 'gemini-9-flash-tts', 'imagen-9', 'gemini-embedding-9'];
  assert.deepEqual(
    ids(
      'google',
      google.map(id => of(id)),
    ),
    ['gemini-10-flash', 'gemini-9-flash'],
    '時刻がなければ番号で',
  );
  assert.deepEqual(
    ids('anthropic', [of('a', 1), of('b', 2), of('c', 3, false)]),
    ['b', 'a'],
    'まもなく終わるものは除く',
  );
});

test('OpenRouter は、作った会社ごとに新しい順で並べる', () => {
  const list = [
    of('zed/one', 1),
    of('zed/two', 2),
    of('zed/two:batch', 2),
    of('~zed/latest'),
    of('openrouter/auto'),
    of('abc/x', 9),
  ];
  assert.deepEqual(ids('openrouter', list), ['abc/x', 'zed/two', 'zed/one']);
});

test('自分のサーバーと、知らない名前の提供元では、どれも除かない', () => {
  for (const service of ['other', 'constructor'])
    assert.deepEqual(ids(service, [of('tts-1', 1), of('b', 2)]), ['b', 'tts-1']);
});
