// 公開用の一式を dist/ に作る。型を外して .js にし、画面のファイルと並べる。置くだけで動く
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const tsc = join(root, 'node_modules/typescript/bin/tsc');

await rm(dist, { recursive: true, force: true });
execFileSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.build.json')], { stdio: 'inherit' });
for (const f of ['index.html', 'app/glass.css', 'app/style', 'LICENSE'])
  await cp(join(root, f), join(dist, f), { recursive: true });
// 画面が読むファイルの写し忘れは、手元のサーバーでは気づけない
const page = await readFile(join(dist, 'index.html'), 'utf8');
const lost = [...page.matchAll(/(?:href|src)="(?!https?:|data:|#)([^"]+)"/g)]
  .map(m => m[1])
  .filter(f => !existsSync(join(dist, f)));
if (lost.length) throw new Error(`dist/ is missing ${lost.join(', ')}`);
console.log(`Built ${dist}`);
