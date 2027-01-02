import { type TestContext, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { type IncomingHttpHeaders, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { buildHeaders } from '../bin/headers.ts';
import { createEditorServer } from '../bin/serve.ts';

async function start(t: TestContext) {
  const server = createEditorServer(fileURLToPath(new URL('..', import.meta.url))).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  // fetch は Host を変えられず、.. も先に畳んでしまう
  return (path: string, host = `localhost:${port}`) =>
    new Promise<{ status?: number; type?: string; headers: IncomingHttpHeaders; body: string }>((done, fail) => {
      request({ host: '127.0.0.1', port, path, agent: false, headers: { host } }, res => {
        let body = '';
        res.setEncoding('utf8').on('data', (s: string) => (body += s));
        res.on('end', () =>
          done({ status: res.statusCode, type: res.headers['content-type'], headers: res.headers, body }),
        );
      })
        .on('error', fail)
        .end();
    });
}

test('serve は、画面に要るものを渡す', async t => {
  const get = await start(t);
  assert.match((await get('/')).body, /<title>Ferrode/);
  assert.match((await get('/app/style/color.css')).type ?? '', /text\/css/);
  const js = await get('/src/core/fraction.js');
  assert.equal(js.status, 200);
  assert.match(js.type ?? '', /javascript/);
  assert.doesNotMatch(js.body, /: Fraction\b/); // 型は外れている
  assert.equal((await get('/examples/index.js')).status, 200);
});

test('書体は手元のファイルだけで足り、権利の表示が付いている', async t => {
  const get = await start(t);
  const css = (await get('/app/style/fonts.css')).body;
  const urls = [...css.matchAll(/url\('?([^')]+)'?\)/g)].map(m => new URL(m[1], 'http://x/app/style/').pathname);
  assert.ok(urls.length > 100);
  for (const path of new Set(urls)) {
    const { status, type } = await get(path);
    assert.deepEqual([status, type], [200, 'font/woff2'], path);
  }
  const root = new URL('..', import.meta.url);
  for (const dir of new Set(urls.map(u => u.slice(1, u.lastIndexOf('/')))))
    assert.match(
      readFileSync(new URL(`${dir}/OFL.txt`, root), 'utf8'),
      /^Copyright [^]*SIL OPEN FONT LICENSE Version 1\.1/,
    );
  const page = (await get('/')).body;
  assert.doesNotMatch(page, /<(?:link|script)[^>]*(?:href|src)="(?:https?:)?\/\//);
  const sheets = [...page.matchAll(/href="([^"]+\.css)"/g)].map(m => m[1]);
  assert.ok(sheets.length > 1);
  for (const file of sheets)
    assert.doesNotMatch((await get(`/${file}`)).body, /(?:url\(|@import)\s*['"]?(?:https?:)?\/\//, file);
});

test('serve は、画面に要らないものを渡さない', async t => {
  const get = await start(t);
  for (const path of [
    '/.git/config',
    '/package.json',
    '/app/../package.json',
    '/app/%2e%2e/.git/config',
    '/app/..%2f.git/config',
    '/../../etc/passwd',
    '/bin/serve.ts',
    '/node_modules/typescript/package.json',
    '/examples/hello.ferrode',
    '/app',
    '/%',
  ])
    assert.equal((await get(path)).status, 404, path);
});

test('serve は、手元を指す名前で開いたときだけ答える', async t => {
  const get = await start(t);
  for (const host of ['localhost', 'localhost:4321', '127.0.0.1:4321', 'ferrode.localhost:4321'])
    assert.equal((await get('/', host)).status, 200, host);
  for (const host of [
    'evil.example',
    'evil.example:4321',
    'localhost.evil.example',
    'evillocalhost',
    '127.0.0.1.evil.example',
  ])
    assert.equal((await get('/', host)).status, 403, host);
});

test('ページは、自分のファイルしか読み込まない', async t => {
  const get = await start(t);
  const { headers, body } = await get('/');
  const policy = headers['content-security-policy'];
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(policy, buildHeaders(body)['content-security-policy']);
  assert.match(String(policy), /^default-src 'none'; script-src 'self' 'sha256-[\w+/]{43}='; style-src 'self';/);
  assert.doesNotMatch(String(policy), /unsafe/);
  // 見出しが許さない書き方を、ページに置かない
  assert.equal(body.match(/<script>/g)?.length, 1);
  assert.doesNotMatch(body, /<style|\s(?:on\w+|style)="/);
});
