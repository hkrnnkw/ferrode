#!/usr/bin/env node
// 使い方:
//   ferrode serve [ポート]                          エディタを開く
//   ferrode render 曲.ferrode [-o 曲.wav] [--bars 16]   音声ファイルに書き出す
//   ferrode check 曲.ferrode                            誤りと、効かない書き方を調べる

import { brokenNotice } from '../src/runtime/notice.ts';
import { createServer } from 'node:http';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, look } from '../src/lang/assist.ts';
import type { Warning } from '../src/lang/lint.ts';
import { type LangError, parse } from '../src/lang/parser.ts';
import { render, encodeWav } from '../src/runtime/render.ts';

const [cmd, ...rest] = process.argv.slice(2);
const opt = (...names: string[]) => {
  const i = rest.findIndex(a => names.includes(a));
  return i < 0 ? undefined : rest.splice(i, 2)[1];
};

const EXT = '.ferrode';
/** import をたどって、曲のあるフォルダから読み集める。見つからないものは、後で誤りとして知らせる */
async function gather(dir: string, src: string, files = new Map<string, string>()): Promise<Map<string, string>> {
  for (const s of parse(src).statements)
    if (s.type === 'import') {
      const found: string[] = [];
      const visit = async (p: string) => {
        for (const e of await readdir(join(dir, p), { withFileTypes: true }).catch(() => []))
          if (e.isDirectory()) await visit(`${p}/${e.name}`);
          else if (e.name.endsWith(EXT)) found.push(`${p}/${e.name.slice(0, -EXT.length)}`);
      };
      const own = await readFile(join(dir, s.path + EXT), 'utf8').catch(() => null);
      if (own !== null) found.push(s.path);
      else await visit(s.path);
      for (const p of found)
        if (!files.has(p)) {
          const text = p === s.path && own !== null ? own : await readFile(join(dir, p + EXT), 'utf8');
          files.set(p, text);
          await gather(dir, text, files);
        }
    }
  return files;
}

async function load(path: string) {
  const src = await readFile(path, 'utf8');
  const dir = dirname(path);
  const files = await gather(dir, src);
  const a = analyze(src, null, files);
  const spot = (e: LangError | Warning, file: string | null = null) => {
    const text = (file ? files.get(file) : src) ?? '';
    const before = text.slice(0, e.from).split('\n');
    const col = before[before.length - 1].length + 1;
    return {
      at: `${file ? join(dir, file + EXT) : path}:${before.length}:${col}`,
      line: text.split('\n')[before.length - 1],
    };
  };
  for (const e of a.errors) {
    const s = spot(e, e.file);
    console.error(`${s.at}: ${e.message}\n  ${s.line}`);
  }
  const warnings = [null, ...files.keys()].flatMap(f =>
    look(a, f).warnings.map(w => `${spot(w, f).at}: warning: ${w.message}`),
  );
  return { program: a.program, errors: a.errors, warnings };
}

if (cmd === 'render') {
  const out = opt('-o', '--out');
  const bars = Number(opt('--bars') ?? 0);
  const [path] = rest;
  if (!path) fail('Name the file to render');
  const { program, errors } = await load(path);
  if (errors.length) process.exit(1);
  const n = bars > 0 ? bars : program.songBars || 8;
  const file = out ?? path.replace(/\.[^.]+$/, '') + '.wav';
  const broken = new Set<string>();
  await writeFile(file, encodeWav(render(program, { bars: n, onBroken: (t, fx) => broken.add(brokenNotice(t, fx)) })));
  for (const t of broken) console.error(`warning: ${t}`);
  console.log(`Wrote ${n} bars (${(n * program.barSec).toFixed(1)} s) to ${file}`);
} else if (cmd === 'check') {
  if (!rest[0]) fail('Name the file to check');
  const { errors, warnings } = await load(rest[0]);
  for (const w of warnings) console.log(w);
  if (errors.length) process.exit(1);
  console.log(warnings.length ? `No errors (${warnings.length} warnings)` : 'No errors');
} else if (cmd === 'serve') {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const port = Number(rest[0] ?? 4321);
  const type: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.ts': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
  };
  /** .ts は型を外して渡す。index.html などは、組み立てた後と同じ .js の名前で呼ぶので、.js がなければ .ts を探す */
  const source = async (file: string): Promise<string | Buffer> => {
    if (extname(file) === '.ts') return stripTypeScriptTypes(await readFile(file, 'utf8'));
    return readFile(file).catch(e => {
      if (extname(file) !== '.js') throw e;
      return source(file.slice(0, -3) + '.ts');
    });
  };
  createServer(async (req, res) => {
    try {
      const p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      const file = normalize(join(root, p === '/' ? 'index.html' : p));
      if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) throw new Error('outside root');
      const body = await source(file);
      res
        .writeHead(200, {
          'content-type': type[extname(file)] ?? 'application/octet-stream',
          'cache-control': 'no-store',
        })
        .end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  }).listen(port, '127.0.0.1', () => console.log(`Open http://localhost:${port}`));
} else fail();

function fail(msg?: string): never {
  if (msg) console.error(msg);
  console.error('Usage: ferrode serve [port] | render song.ferrode [-o song.wav] [--bars 16] | check song.ferrode');
  process.exit(1);
}
