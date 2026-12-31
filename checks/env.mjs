// 画面の検査が使う場所。番号と画像の置き場は run.mjs が渡す
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
export const PORT = process.env.FERRODE_PORT ?? 4321;
export const OUT = join(process.env.FERRODE_SHOTS ?? join(tmpdir(), 'ferrode-checks'), '/');
mkdirSync(OUT, { recursive: true });
