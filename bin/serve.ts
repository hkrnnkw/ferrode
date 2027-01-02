// 手元でエディタを開くためのサーバー。渡すのは、組み立てた dist/ に入るものと同じ範囲だけ

import { readFile } from 'node:fs/promises';
import { type Server, createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { extname, join, normalize, relative, sep } from 'node:path';
import { buildHeaders } from './headers.ts';

const TYPE: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.ts': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
};
const OPEN = new Set(['app', 'src', 'examples']);

/**
 * 手元を指す名前か。よそのサイトが自分の名前を 127.0.0.1 に向け直すと、ブラウザからは同じサイトに見えて中身を読めてしまう。
 * localhost で終わる名前は、よそからは向け直せない
 */
const isLocal = (host = ''): boolean => /^(127\.0\.0\.1|([a-z0-9-]+\.)*localhost)(:\d+)?$/i.test(host);

/** .ts は型を外して渡す。index.html などは、組み立てた後と同じ .js の名前で呼ぶので、.js がなければ .ts を探す */
async function readSource(file: string): Promise<string | Buffer> {
  if (extname(file) === '.ts') return stripTypeScriptTypes(await readFile(file, 'utf8'));
  return readFile(file).catch(e => {
    if (extname(file) !== '.js') throw e;
    return readSource(file.slice(0, -3) + '.ts');
  });
}

export function createEditorServer(root: string): Server {
  return createServer(async (req, res) => {
    if (!isLocal(req.headers.host)) {
      res.writeHead(403).end('Open this page as localhost');
      return;
    }
    try {
      const p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      const file = normalize(join(root, p === '/' ? 'index.html' : p));
      const path = relative(root, file);
      const type = TYPE[extname(file)];
      if (!type || !(path === 'index.html' || OPEN.has(path.split(sep)[0]))) throw new Error('not part of the page');
      const body = await readSource(file);
      const guard = path === 'index.html' ? buildHeaders(body.toString()) : {};
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', ...guard }).end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
}
