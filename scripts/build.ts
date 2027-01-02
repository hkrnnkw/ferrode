// 公開用の一式を dist/ に作る。型を外して .js にし、画面のファイルと並べる。置くだけで動く。
// VERSION にリリースのタグかコミットを渡すと、メニューのいちばん下に出す
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHeaders } from '../bin/headers.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const tsc = join(root, 'node_modules/typescript/bin/tsc');

await rm(dist, { recursive: true, force: true });
execFileSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.build.json')], { stdio: 'inherit' });
for (const f of ['index.html', 'app/style', 'app/fonts', 'LICENSE'])
  await cp(join(root, f), join(dist, f), { recursive: true });
// 画面が読むファイルの写し忘れは、手元のサーバーでは気づけない
const home = join(dist, 'index.html');
const page = await readFile(home, 'utf8');
const files = [...page.matchAll(/(?:href|src)="(?!https?:|data:|#)([^"]+)"/g)].map(m => m[1]);
for (const css of files.filter(f => f.endsWith('.css')))
  for (const [, url] of (await readFile(join(dist, css), 'utf8')).matchAll(/url\(['"]?(?!https?:|data:|#)([^'")]+)/g))
    files.push(join(dirname(css), url));
const lost = files.filter(f => !existsSync(join(dist, f)));
if (lost.length) throw new Error(`dist/ is missing ${lost.join(', ')}`);
// Cloudflare Pages は、ここに書いた見出しをどのファイルにも付ける
const headers = Object.entries(buildHeaders(page)).map(([k, v]) => `  ${k}: ${v}\n`);
await writeFile(join(dist, '_headers'), `/*\n${headers.join('')}`);
// AI を貸す口(edge)。呼ばれるのは /api の下だけで、ほかのファイルはそのまま配られる
await writeFile(join(dist, '_worker.js'), "export { default } from './edge/worker.js';\n");
await writeFile(join(dist, '_routes.json'), `${JSON.stringify({ version: 1, include: ['/api/*'], exclude: [] })}\n`);
const version = (process.env.VERSION ?? '').replace(/^([0-9a-f]{7})[0-9a-f]{33}$/, '$1');
if (version) {
  // タグには HTML で意味を持つ字も使える
  const text = version.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  const empty = '<p id="version" hidden></p>';
  if (!page.includes(empty)) throw new Error('index.html has no place for the version');
  await writeFile(
    home,
    page.replace(empty, () => `<p id="version">${text}</p>`),
  );
}
console.log(`Built ${dist}`);
