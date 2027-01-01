// Claude Code が手を止めるたびに呼ばれ(.claude/settings.json)、変更があれば調べる。誤りがあれば 2 で終わり、直すまで続けさせる。
// 画面の検査と速さのテストは、時間がかかったり、ほかの作業の重さで結果が揺れたりするので、GitHub Actions に任せる
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { cwd } = JSON.parse(readFileSync(0, 'utf8')) as { cwd: string };
const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** 別の worktree で書いていれば、そちらを調べる */
function findRoot(): string {
  const own = fileURLToPath(new URL('..', import.meta.url));
  try {
    const top = git(cwd, 'rev-parse', '--show-toplevel');
    return existsSync(join(top, 'scripts/check-on-stop.ts')) ? top : own;
  } catch {
    return own;
  }
}
const root = findRoot();

// プッシュ済みで、手元に変更もなければ、GitHub Actions が調べている
if (!git(root, 'status', '--porcelain') && git(root, 'branch', '-r', '--contains', 'HEAD')) process.exit(0);

// 同じ中身は一度しか調べない。直せない誤りを知らせ続けて、止まれなくなることもない
const hash = createHash('sha256');
for (const f of new Set(git(root, 'ls-files', '-co', '--exclude-standard', '-z').split('\0')))
  if (f && existsSync(join(root, f))) hash.update(`${f}\0`).update(readFileSync(join(root, f)));
const now = hash.digest('hex');
const memo = resolve(root, git(root, 'rev-parse', '--git-path', 'checked-on-stop'));
if (existsSync(memo) && readFileSync(memo, 'utf8') === now) process.exit(0);

if (!existsSync(join(root, 'node_modules'))) {
  console.error('変更を調べる道具がありません。npm ci で入れてください');
  process.exit(2);
}
const run = (name: string, cmd: string, ...args: string[]) =>
  new Promise<string>(done => {
    const p = spawn(cmd, args, { cwd: root });
    const out: string[] = [];
    for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', (t: string) => out.push(t));
    p.on('error', e => done(`## ${name}\n${e.message}`));
    p.on('close', code =>
      done(code === 0 ? '' : `## ${name}\n${out.join('').trim().split('\n').slice(-60).join('\n')}`),
    );
  });
const failed = (
  await Promise.all([
    run('npm run types', 'npm', 'run', '-s', 'types'),
    run('npm run lint', 'npm', 'run', '-s', 'lint'),
    run('npm run format:check (npm run format で直る)', 'npm', 'run', '-s', 'format:check'),
    run('npm test', process.execPath, '--test', '--test-reporter=spec', 'test/*.test.ts'),
  ])
).filter(Boolean);
writeFileSync(memo, now);
if (failed.length) {
  console.error(`変更に誤りがあります。直してください。\n\n${failed.join('\n\n')}`);
  process.exitCode = 2;
}
