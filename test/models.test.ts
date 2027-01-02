// 提供元の一覧から、曲作りに使えるモデルを並べる。名前の番号は、どれも実在しないもの
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type Listed, choices } from '../app/models.ts';

const of = (id: string, more: Partial<Listed> = {}): Listed => ({ id, name: '', at: 0, line: '', fit: true, ...more });
const ids = (service: string, list: Listed[]) => choices(service, list).groups.flatMap(([, l]) => l.map(c => c.id));
const best = (service: string, list: Listed[]) => choices(service, list).best?.id;

test('お勧めは、決まった系統のいちばん新しいもの', () => {
  const opus = { line: 'opus' };
  const list = [of('a', { at: 3 }), of('b', { ...opus, at: 1 }), of('c', { ...opus, at: 2, name: 'C' })];
  assert.deepEqual(choices('anthropic', list).best, { id: 'c', name: 'C' });
  assert.equal(
    best('openai', [of('gpt-91-sol', { at: 1 }), of('gpt-92-sol', { at: 2 }), of('gpt-93', { at: 3 })]),
    'gpt-92-sol',
  );
  // 時刻を返さない提供元では、番号の大きいほう
  assert.equal(
    best(
      'google',
      ['gemini-9-neon', 'gemini-10.2-neon', 'gemini-10-neon'].map(id => of(id)),
    ),
    'gemini-10.2-neon',
  );
  assert.equal(best('openai', [of('something-new')]), undefined, '決まりに合うものがなければ、勧めない');
  assert.equal(best('anthropic', [of('b', { ...opus, fit: false })]), undefined, 'まもなく終わるものは勧めない');
});

test('曲作りに使えないものは出さず、新しい順に並べる', () => {
  const bad = [
    'text-embedding-9',
    'tts-9',
    'gpt-realtime-9',
    'gpt-image-9',
    'gpt-99-sol-pro',
    'gpt-99-codex',
    'gpt-99-latest',
  ];
  const list = [...bad, 'gpt-98-2027-01-01', 'gpt-98', 'gpt-97-2027-01-01'].map((id, at) => of(id, { at }));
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
  );
});

test('OpenRouter は、作った会社ごとに分ける', () => {
  const list = [
    of('zed/one', { name: 'Zed: One', at: 1 }),
    of('zed/two', { name: 'Two', at: 2 }),
    of('zed/two:batch', { name: 'Two (batch)', at: 2 }),
    of('~zed/latest', { name: 'Zed: Latest' }),
    of('openrouter/auto', { name: 'Auto' }),
    of('abc/x', { at: 9 }),
    of('anthropic/claude-opus-99', { name: 'Anthropic: Opus 99' }),
  ];
  assert.deepEqual(choices('openrouter', list), {
    best: { id: 'anthropic/claude-opus-99', name: 'Opus 99' },
    groups: [
      ['abc', [{ id: 'abc/x', name: 'abc/x' }]],
      ['Anthropic', [{ id: 'anthropic/claude-opus-99', name: 'Opus 99' }]],
      [
        'Zed',
        [
          { id: 'zed/two', name: 'Two' },
          { id: 'zed/one', name: 'One' },
        ],
      ],
    ],
  });
});

test('自分のサーバーと、知らない名前の提供元には、何も勧めない', () => {
  for (const service of ['other', 'constructor'])
    assert.deepEqual(choices(service, [of('a')]), { best: null, groups: [] }, service);
});
