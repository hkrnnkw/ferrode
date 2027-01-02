import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { DAILY, DOOR, LONGEST, getHome } from '../edge/worker.ts';
import { LENT, askLent, fetchOffered } from '../app/lent.ts';
import { toFault } from '../app/service.ts';

const SITE = 'https://ferrode.test';
const SRC = 'kick: x... | bd';
const makeSaid = (content: string, finish_reason: string | null = null) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason }] })}\n\n`;
type Env = Parameters<typeof worker.fetch>[1];
/** 返した後に続ける仕事 */
const jobs: Promise<unknown>[] = [];
const call = (r: Request, env: Env) => worker.fetch(r, env, { waitUntil: j => void jobs.push(j) });
/** AI と、回数の控えのまね */
function pretend(reply: () => string = () => makeSaid('hi') + makeSaid('', 'stop')) {
  const asked: { model: string; input: { messages: { content: string }[]; max_tokens: number } }[] = [];
  const kept = new Map<string, string>();
  const env: Env & Required<Pick<Env, 'AI' | 'TALLY'>> = {
    AI: {
      run: async (model, input) => {
        asked.push({ model, input: input as (typeof asked)[number]['input'] });
        return new Response(reply()).body!;
      },
    },
    TALLY: {
      get: async k => kept.get(k) ?? null,
      put: async (k, v) => void kept.set(k, v),
    },
  };
  return { asked, kept, env };
}
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(SITE + LENT, {
    method: 'POST',
    headers: { origin: SITE, 'cf-connecting-ip': '192.0.2.1', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const order = { src: SRC, files: [], name: 'kick', wish: 'Vary it' };
const readError = async (r: Response) => [r.status, ((await r.json()) as { error: string }).error];

test('AI と控えの両方がつながっている所でだけ貸す', async () => {
  const { env, asked } = pretend();
  const get = (e: Env, path = LENT) => call(new Request(SITE + path), e);
  assert.deepEqual(await (await get(env)).json(), { model: 'gpt-oss-120b' });
  for (const e of [{}, { AI: env.AI }, { TALLY: env.TALLY }]) {
    assert.equal((await get(e)).status, 404);
    assert.equal((await call(post(order), e)).status, 404);
  }
  assert.equal((await get(env, '/api/else')).status, 404);
  assert.equal(asked.length, 0);
});

test('文面は口の側で組み立て、答えをそのまま流す', async () => {
  const { env, asked } = pretend();
  const r = await call(post({ ...order, files: [['drums', 'synth a = sine(1)']] }), env);
  assert.equal(r.headers.get('content-type'), 'text/event-stream');
  assert.match(await r.text(), /"hi"/);
  const [{ model, input }] = asked;
  assert.equal(model, '@cf/openai/gpt-oss-120b');
  const [{ content }] = input.messages;
  for (const s of [SRC, 'Rewrite the track "kick"', '--- drums', 'synth a = sine(1)'])
    assert.ok(content.includes(s), s);
  assert.ok(input.max_tokens > 0);
});

test('一人が一日に頼める回数を守り、ほかの人には響かない', async () => {
  const { env, asked, kept } = pretend();
  for (let i = 0; i < DAILY; i++) assert.equal((await call(post(order), env)).status, 200);
  assert.deepEqual(await readError(await call(post(order), env)), [429, 'yours']);
  assert.equal(asked.length, DAILY);
  assert.equal((await call(post(order, { 'cf-connecting-ip': '192.0.2.2' }), env)).status, 200);
  assert.ok(![...kept.keys()].some(k => k.includes('192.0.2')), 'アドレスをそのまま残さない');
});

test('回数を控えられなければ、AI に頼まない', async t => {
  t.mock.method(console, 'error', () => {});
  const { env, asked } = pretend();
  env.TALLY.put = async () => {
    throw new Error('KV PUT failed: 429 Too Many Requests');
  };
  assert.deepEqual(await readError(await call(post(order), env)), [503, 'busy']);
  assert.equal(asked.length, 0);
});

test('AI が答えられなかった分は、回数に入れない', async t => {
  t.mock.method(console, 'error', () => {});
  const state = { down: true };
  const { env } = pretend(() => {
    if (state.down) throw new Error('3040: Capacity temporarily exceeded');
    return makeSaid('hi', 'stop');
  });
  jobs.length = 0;
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(await readError(await call(post(order), env)), [503, 'busy']);
    await Promise.all(jobs);
  }
  assert.equal(jobs.length, 3);
  state.down = false;
  for (let i = 0; i < DAILY; i++) assert.equal((await call(post(order), env)).status, 200);
  assert.deepEqual(await readError(await call(post(order), env)), [429, 'yours']);
});

test('全員分の枠が切れた後は、回数を戻さず、頼み直しで控えに書き続けない', async t => {
  t.mock.method(console, 'error', () => {});
  const { env } = pretend(() => {
    throw new Error('3036: You have used up your daily free allocation of 10,000 neurons');
  });
  jobs.length = 0;
  for (let i = 0; i < DAILY; i++) assert.deepEqual(await readError(await call(post(order), env)), [429, 'spent']);
  assert.deepEqual(await readError(await call(post(order), env)), [429, 'yours']);
  assert.equal(jobs.length, 0);
});

test('IPv6 は、前半が同じなら同じ人とみなす', () => {
  assert.equal(getHome('192.0.2.1'), '192.0.2.1');
  assert.equal(getHome('2001:db8:0:1:2:3:4:5'), '2001:db8:0:1');
  assert.equal(getHome('2001:db8:0:1::9'), getHome('2001:0db8:0:1:ffff::'));
  assert.equal(getHome('2001:db8::1'), '2001:db8:0:0');
  assert.equal(getHome('::1'), '0:0:0:0');
});

test('形の違うもの、長すぎるもの、ほかのサイトからのものは、AI に渡さない', async () => {
  const { env, asked } = pretend();
  const getStatus = async (r: Request) => (await call(r, env)).status;
  for (const bad of [
    '{',
    'null',
    '[]',
    { src: SRC },
    { ...order, files: [['a']] },
    { ...order, wish: 'x'.repeat(2000) },
  ])
    assert.equal(await getStatus(post(bad)), 400, JSON.stringify(bad).slice(0, 40));
  assert.equal(await getStatus(post({ ...order, src: 'x'.repeat(LONGEST + 1) })), 413);
  assert.equal(await getStatus(post({ ...order, files: [['a', 'x'.repeat(LONGEST)]] })), 413);
  assert.equal(await getStatus(post(order, { origin: 'https://else.test' })), 403);
  assert.equal(await getStatus(new Request(SITE + LENT, { method: 'DELETE' })), 405);
  assert.equal(asked.length, 0);
});

test('無料枠を使い切ったことを、混雑やほかのしくじりと見分ける', async t => {
  t.mock.method(console, 'error', () => {});
  const getWhy = async (message: string) => {
    const { env } = pretend(() => {
      throw new Error(message);
    });
    return (await readError(await call(post(order), env)))[1];
  };
  assert.equal(await getWhy('3036: You have used up your daily free allocation of 10,000 neurons'), 'spent');
  assert.equal(await getWhy('3040: Capacity temporarily exceeded, please try again.'), 'busy');
  assert.equal(await getWhy('5007: No such model'), 'failed');
});

test('画面の側から頼むと、口まで通り、断られた訳が言葉になる', async t => {
  const { env } = pretend();
  t.mock.method(globalThis, 'fetch', (path: string, o: RequestInit = {}) => {
    const headers = { ...(o.headers as Record<string, string>), origin: SITE, 'cf-connecting-ip': '192.0.2.1' };
    return call(new Request(SITE + path, { ...o, headers }), env);
  });
  assert.equal(await fetchOffered(), 'gpt-oss-120b');
  const seen: string[] = [];
  const signal = new AbortController().signal;
  const ask = (src = SRC) =>
    askLent({ src, files: new Map([['a', 'b']]), count: 3 }, { signal, onText: s => seen.push(s.text) });
  assert.deepEqual(await ask(), { text: 'hi' });
  assert.deepEqual(seen, ['hi']);
  const getCode = (p: Promise<unknown>) => p.then(null, (e: unknown) => toFault(e).code);
  assert.equal(await getCode(ask('x'.repeat(LONGEST + 1))), 'big');
  for (let i = 1; i < DAILY; i++) await ask();
  assert.equal(await getCode(ask()), 'yours');
});

test('Workers AI だけの形で流れてきても読み、何も読めなければ、しくじりと伝える', async t => {
  const ask = (body: string) => {
    t.mock.method(globalThis, 'fetch', async () => new Response(body));
    return askLent({ src: SRC }, { signal: new AbortController().signal, onText: () => {} });
  };
  const own = [{ response: 'a: ' }, { response: 0 }, { response: '' }]
    .map(v => `data: ${JSON.stringify(v)}\n\n`)
    .join('');
  assert.deepEqual(await ask(`${own}data: [DONE]\n\n`), { text: 'a: 0' });
  await assert.rejects(ask('data: {"odd":"x"}\n\ndata: [DONE]\n\n'), e => toFault(e).code === 'failed');
});

test('貸していない所では、静かに借りない', async t => {
  for (const r of [
    () => new Response('', { status: 404 }),
    () => new Response('<!doctype html>'),
    () => Response.error(),
  ]) {
    t.mock.method(globalThis, 'fetch', async () => r());
    assert.equal(await fetchOffered(), null);
  }
});

const TEAM = 'https://team.cloudflareaccess.com';
const AUD = 'a'.repeat(64);
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const generatePair = () =>
  crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, [
    'sign',
    'verify',
  ]);
const encodeJson = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
/** Access が渡す印のまね */
async function signPass(key: CryptoKey, claims: object = {}, head: object = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = { iss: TEAM, aud: [AUD], iat: now, nbf: now, exp: now + 60, email: 'dev@ferrode.test', ...claims };
  const said = `${encodeJson({ alg: 'RS256', kid: 'now', ...head })}.${encodeJson(body)}`;
  const sign = await crypto.subtle.sign(RSA.name, key, new TextEncoder().encode(said));
  return `${said}.${Buffer.from(sign).toString('base64url')}`;
}
const makeCookie = (pass: string) => ({ cookie: `other=1; CF_Authorization=${pass}` });

test('ログインした開発者は、一人分の回数を数えない', async t => {
  const { privateKey, publicKey } = await generatePair();
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'now' };
  const certs = t.mock.method(globalThis, 'fetch', async () => Response.json({ keys: [{ kid: 'old' }, jwk] }));
  const { env, asked, kept } = pretend();
  const gated = { ...env, ACCESS_TEAM: TEAM, ACCESS_AUD: AUD };
  const pass = await signPass(privateKey);
  for (let i = 0; i < DAILY; i++) await call(post(order), gated);
  const before = [...kept];
  for (const h of [makeCookie(pass), { 'cf-access-jwt-assertion': pass }])
    for (let i = 0; i <= DAILY; i++) assert.equal((await call(post(order, h), gated)).status, 200);
  assert.deepEqual([...kept], before);
  assert.equal(asked.length, DAILY + 2 * (DAILY + 1));
  assert.deepEqual(certs.mock.calls[0].arguments as unknown[], [`${TEAM}/cdn-cgi/access/certs`]);
  // 曲の長さと、ほかのサイトからの頼みは、開発者でも断る
  assert.equal((await call(post({ ...order, src: 'x'.repeat(LONGEST + 1) }, makeCookie(pass)), gated)).status, 413);
  assert.equal((await call(post(order, { ...makeCookie(pass), origin: 'https://else.test' }), gated)).status, 403);
  // 設定がなければ、印があっても特別には扱わない
  assert.deepEqual(await readError(await call(post(order, makeCookie(pass)), env)), [429, 'yours']);
});

test('開発者の頼みに AI が答えられなくても、同じ回線の人の回数は変わらない', async t => {
  t.mock.method(console, 'error', () => {});
  const { privateKey, publicKey } = await generatePair();
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'now' };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ keys: [jwk] }));
  const state = { down: false };
  const { env, kept } = pretend(() => {
    if (state.down) throw new Error('5007: No such model');
    return makeSaid('hi', 'stop');
  });
  const gated = { ...env, ACCESS_TEAM: TEAM, ACCESS_AUD: AUD };
  for (let i = 0; i < 3; i++) await call(post(order), gated);
  const before = [...kept];
  state.down = true;
  jobs.length = 0;
  assert.deepEqual(await readError(await call(post(order, makeCookie(await signPass(privateKey))), gated)), [
    502,
    'failed',
  ]);
  await Promise.all(jobs);
  assert.deepEqual([...kept], before);
});

test('確かめられない印では、ふつうの人と同じに数える', async t => {
  t.mock.method(console, 'error', () => {});
  const { privateKey, publicKey } = await generatePair();
  const other = await generatePair();
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'now' };
  const state = { down: false };
  t.mock.method(globalThis, 'fetch', async () =>
    state.down ? new Response('', { status: 500 }) : Response.json({ keys: [jwk] }),
  );
  const { env } = pretend();
  const gated = { ...env, ACCESS_TEAM: TEAM, ACCESS_AUD: AUD };
  for (let i = 0; i < DAILY; i++) await call(post(order), gated);
  const good = await signPass(privateKey);
  const checkRefused = async (pass: string, why: string) => {
    assert.deepEqual(await readError(await call(post(order, makeCookie(pass)), gated)), [429, 'yours'], why);
    assert.equal((await call(new Request(SITE + DOOR, { headers: makeCookie(pass) }), gated)).status, 403, why);
  };
  const past = Date.now() / 1000 - 1;
  await checkRefused(await signPass(other.privateKey), 'ほかの鍵の署名');
  await checkRefused(await signPass(privateKey, { exp: past }), '期限切れ');
  await checkRefused(await signPass(privateKey, { nbf: past + 60 }), 'まだ使えない');
  await checkRefused(await signPass(privateKey, { aud: ['b'] }), 'ほかのアプリケーション');
  await checkRefused(await signPass(privateKey, { iss: 'https://else.cloudflareaccess.com' }), 'ほかのチーム');
  await checkRefused(await signPass(privateKey, {}, { alg: 'none' }), '署名なし');
  await checkRefused(await signPass(privateKey, {}, { kid: 'lost' }), '知らない鍵');
  const [head, , sign] = good.split('.');
  await checkRefused(`${head}.${encodeJson({ iss: TEAM, aud: [AUD], exp: past + 999 })}.${sign}`, '書き換えた中身');
  for (const odd of ['x', 'a.b.c', `${good}.x`, '..']) await checkRefused(odd, odd);
  state.down = true;
  await checkRefused(good, '鍵を取れない');
});

test('ログインの口は、確かめられた人だけをアプリへ送る', async t => {
  const { privateKey, publicKey } = await generatePair();
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'now' };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ keys: [jwk] }));
  const gate = { ACCESS_TEAM: `${TEAM}/`, ACCESS_AUD: AUD };
  const headers = makeCookie(await signPass(privateKey));
  const r = await call(new Request(SITE + DOOR, { headers }), gate);
  assert.deepEqual([r.status, r.headers.get('location')], [302, '/']);
  assert.equal((await call(new Request(SITE + DOOR), gate)).status, 403);
  assert.equal((await call(new Request(SITE + DOOR, { headers }), {})).status, 403);
});
