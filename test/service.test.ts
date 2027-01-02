import { type TestContext, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type Link, faultOf, models, probe, sampler } from '../app/service.ts';

const link = (service: string, more: Partial<Link> = {}): Link => ({
  service,
  base: '',
  key: 'k-1',
  model: 'm',
  ...more,
});
interface Call {
  url: string;
  headers: Record<string, string>;
  body: { model: string; stream: boolean; max_tokens?: number } | null;
}
const real = globalThis.fetch;
/** 提供元のまね。頼まれたことを残す */
function serve(t: TestContext, reply: () => Response): Call[] {
  const calls: Call[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, o: RequestInit) => {
    calls.push({
      url,
      headers: o.headers as Record<string, string>,
      body: typeof o.body === 'string' ? JSON.parse(o.body) : null,
    });
    return reply();
  });
  return calls;
}
/** 文字を、size バイトずつに切って流す */
const flow = (text: string, size = 7): Response => {
  const all = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream({
      start(c) {
        for (let i = 0; i < all.length; i += size) c.enqueue(all.slice(i, i + size));
        c.close();
      },
    }),
  );
};
const data = (...list: unknown[]) => list.map(v => `data: ${JSON.stringify(v)}\n\n`).join('');
const chat = (content: string, finish_reason: string | null = null) => ({
  choices: [{ delta: { content }, finish_reason }],
});
const signal = new AbortController().signal;
const ask = async (l: Link) => {
  const seen: string[] = [];
  const { text } = await sampler(l)('q', { signal, onText: s => seen.push(s.text) });
  return { text, seen };
};
const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => faultOf(e).code,
  );

test('OpenAI の形。文字の途中で切れて届いても、つながる', async t => {
  const calls = serve(t, () =>
    flow(`: 待っています\r\n\r\n${data(chat('低い'), chat('音'), chat('', 'stop'))}data: [DONE]\n\n`, 2),
  );
  assert.deepEqual(await ask(link('openai')), { text: '低い音', seen: ['低い', '低い音'] });
  assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(calls[0].headers.authorization, 'Bearer k-1');
  assert.deepEqual([calls[0].body?.model, calls[0].body?.stream, calls[0].body?.max_tokens], ['m', true, undefined]);
});
test('終わりの知らせに文字が付いていても、落とさない', async t => {
  serve(t, () => flow(data(chat('a'), chat('b', 'stop'))));
  assert.equal((await ask(link('google'))).text, 'ab');
});
test('Anthropic の形', async t => {
  const calls = serve(t, () =>
    flow(
      `event: message_start\n${data({ type: 'message_start', message: {} })}${data(
        { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: '考え' } },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: 'a' } },
        { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
        { type: 'message_stop' },
      )}`,
    ),
  );
  assert.equal((await ask(link('anthropic'))).text, 'a');
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(calls[0].headers['x-api-key'], 'k-1');
  assert.ok(calls[0].body?.max_tokens);
});
test('しくじりを見分ける', async t => {
  const status = async (s: number, text = '') => {
    serve(t, () => new Response(text, { status: s }));
    return code(ask(link('google')));
  };
  assert.deepEqual(
    [await status(401), await status(400, 'Please pass a valid API key'), await status(400), await status(404)],
    ['rejected', 'rejected', 'failed', 'missing'],
  );
  assert.deepEqual([await status(429), await status(529), await status(500)], ['busy', 'busy', 'failed']);
  assert.equal(await status(403), 'refused');
  serve(t, () => new Response('', { status: 404 }));
  assert.equal(await code(ask(link('other', { base: 'http://localhost:1' }))), 'nowhere');
  const body = async (l: Link, text: string) => {
    serve(t, () => flow(text));
    return code(ask(l));
  };
  assert.equal(await body(link('openai'), data(chat('a'))), 'cut');
  assert.equal(await body(link('openai'), data(chat('', 'length'))), 'long');
  const full = [{ type: 'message_delta', delta: { stop_reason: 'max_tokens' } }, { type: 'message_stop' }];
  assert.equal(await body(link('anthropic'), data(...full)), 'long');
  assert.equal(await body(link('openai'), data(chat('', 'content_filter'))), 'declined');
  assert.equal(await body(link('openai'), 'data: <html>\n'), 'failed');
  assert.equal(await body(link('openrouter'), data({ error: { code: 429 } })), 'busy');
  assert.equal(await body(link('anthropic'), data({ type: 'error', error: { type: 'overloaded_error' } })), 'busy');
  assert.equal(
    await body(link('anthropic'), data({ type: 'message_delta', delta: { stop_reason: 'refusal' } })),
    'declined',
  );
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  assert.equal(await code(ask(link('openai'))), 'unreachable');
});
test('キーは、https か、この端末の中にだけ送る', async t => {
  const calls = serve(t, () => flow(data(chat('a', 'stop'))));
  const to = (base: string) => code(ask(link('other', { base })));
  for (const bad of [
    '',
    'x',
    'http://example.com/v1',
    'http://localhost.example.com',
    'ftp://localhost',
    'javascript:1',
  ])
    assert.equal(await to(bad), 'address', bad);
  assert.equal(calls.length, 0);
  assert.equal(await to('http://localhost:11434/v1/'), null);
  assert.equal(await to('https://example.com/v1'), null);
  assert.deepEqual(
    calls.map(c => c.url),
    ['http://localhost:11434/v1/chat/completions', 'https://example.com/v1/chat/completions'],
  );
  // ほかの提供元を選んでいれば、書いてあるアドレスは使わない
  await ask(link('openai', { base: 'https://example.com' }));
  assert.equal(calls[2].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(await code(ask(link('openai', { key: 'キー' }))), 'rejected');
  assert.equal(calls.length, 3);
  // キーの要らないサーバーと一覧には、見出しを付けない
  assert.equal(await code(ask(link('other', { base: 'http://localhost:1', key: '' }))), null);
  assert.equal(calls[3].headers.authorization, undefined);
});
test('別の所へ移すと言われても、曲とキーを送り直さない', async t => {
  t.mock.method(globalThis, 'fetch', real); // ほかのテストの偽物が残っていても、本物で確かめる
  const got: string[] = [];
  const server = createServer((req, res) => {
    got.push(req.url ?? '');
    res.writeHead(307, { location: '/elsewhere' }).end();
  }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  assert.equal(await code(ask(link('other', { base }))), 'unreachable');
  assert.deepEqual(got, ['/v1/chat/completions']);
});

test('モデルの一覧と、つながるかの確かめ', async t => {
  serve(t, () => Response.json({ data: [{ id: 'models/a' }, { id: 'b', created: 2 }, {}] }));
  const none = { name: '', at: 0, fit: true };
  assert.deepEqual(await models(link('google'), signal), [
    { ...none, id: 'a' },
    { ...none, id: 'b', at: 2000 },
  ]);
  const at = '2027-01-01T00:00:00Z';
  const old = { id: 'd', lifecycle: 'deprecated' };
  serve(t, () => Response.json({ data: [{ id: 'c', display_name: 'C', created_at: at, lifecycle: 'active' }, old] }));
  assert.deepEqual(await models(link('anthropic'), signal), [
    { id: 'c', name: 'C', at: Date.parse(at), fit: true },
    { ...none, id: 'd', fit: false },
  ]);
  const out = (...output_modalities: string[]) => ({ architecture: { output_modalities } });
  serve(t, () =>
    Response.json({
      data: [
        { id: 'e/f', name: 'E: F', ...out('text') },
        { id: 'e/g', ...out('text', 'image') },
      ],
    }),
  );
  assert.deepEqual(await models(link('openrouter'), signal), [
    { ...none, id: 'e/f', name: 'E: F' },
    { ...none, id: 'e/g', fit: false },
  ]);
  serve(t, () => Response.json({}));
  assert.deepEqual(await models(link('openai'), signal), []);
  serve(t, () => flow(data(chat('a')))); // 本文が届けば十分で、終わりは待たない
  await probe(link('openai'), signal);
  const calls = serve(t, () => flow(data({ type: 'message_delta', delta: { stop_reason: 'max_tokens' } })));
  await probe(link('anthropic'), signal);
  assert.equal(calls[0].body?.max_tokens, 16);
  serve(t, () => flow(data(chat(''), { error: { code: 502 } })));
  assert.equal(await code(probe(link('openrouter'), signal)), 'failed');
  serve(t, () => new Response('', { status: 404 }));
  assert.equal(await code(probe(link('openai'), signal)), 'missing');
});
test('明らかにほかの提供元のキーは、送らずに知らせる', async t => {
  const calls = serve(t, () => flow(data(chat('a', 'stop'), { type: 'message_stop' })));
  const why = (l: Link) =>
    ask(l).then(
      () => '',
      (e: unknown) => faultOf(e).message,
    );
  const keys = [
    ['anthropic', 'Anthropic', 'sk-ant-api03-x'],
    ['openrouter', 'OpenRouter', 'sk-or-v1-x'],
    ['openai', 'OpenAI', 'sk-proj-x'],
    ['google', 'Google', 'AIzaSyx'],
    ['google', 'Google', 'AQ.x'],
  ];
  for (const [owner, name, key] of keys) {
    for (const service of ['anthropic', 'openrouter', 'openai', 'google']) {
      const said = await why(link(service, { key }));
      if (service === owner) assert.equal(said, '');
      else assert.ok(said.startsWith(`This looks like a key for ${name}, so it was not sent to `), said);
    }
    // 中継のサーバーなら、どの提供元のキーでも使うことがある
    assert.equal(await why(link('other', { base: 'https://example.com/v1', key })), '');
  }
  assert.equal(calls.length, 2 * keys.length);
});
