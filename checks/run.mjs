// 画面の検査をまとめて実行する: node checks/run.mjs [名前の一部]
// 自分でサーバーを立て、三つずつ並べて走らせ、一つでも通らなければ 1 で終わる。Playwright と Chromium が要る。
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
const port = process.env.FERRODE_PORT ?? '4399';
const JOBS = [
  'all',
  'leanall',
  'v',
  'tree main',
  'tree ex',
  'tree small',
  'chop',
  'loop',
  'mag main',
  'mag part',
  'mag small',
  'mag err',
  'mag2 old',
  'mag2 pull',
  'mag2 heavy',
  'mag-files',
].filter(j => !process.argv[2] || j.includes(process.argv[2]));
const server = spawn(process.execPath, [here + '../bin/ferrode.js', 'serve', port], { stdio: 'ignore' });
for (let i = 0; ; i++) {
  try {
    await fetch(`http://localhost:${port}/`);
    break;
  } catch (e) {
    if (i > 50) throw e;
    await new Promise(r => setTimeout(r, 100));
  }
}
const run = job =>
  new Promise(done => {
    const [name, ...args] = job.split(' ');
    const t = Date.now();
    let out = '';
    const p = spawn(process.execPath, [here + name + '.mjs', ...args], {
      env: { ...process.env, FERRODE_PORT: port },
      timeout: 100_000,
    });
    p.stdout.on('data', d => (out += d));
    p.stderr.on('data', d => (out += d));
    p.on('close', code => {
      // v は、画面ごとのはみ出しの数(n1 0)と、誤りの一覧([])を出す
      const ok =
        code === 0 && (name === 'v' ? /^\[\]\s*$/m.test(out) && !/^n\d [^0]/m.test(out) : /\bbad 0\s*$/.test(out));
      console.log(ok ? 'ok ' : 'NG ', job, `${((Date.now() - t) / 1000).toFixed(1)}s`);
      if (!ok)
        console.log(
          out
            .split('\n')
            .filter(l => l && !/^(ok |LOG|    at)/.test(l))
            .join('\n')
            .slice(0, 3000),
        );
      done(ok);
    });
  });
let failed = 0;
const queue = [...JOBS];
await Promise.all(
  [1, 2, 3].map(async () => {
    while (queue.length) if (!(await run(queue.shift()))) failed++;
  }),
);
server.kill();
console.log(`checks ${JOBS.length} failed ${failed}`);
process.exitCode = failed ? 1 : 0;
