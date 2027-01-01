import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/ferrode.ts', import.meta.url));
/** src を曲にして check した結果 */
function check(src: string) {
  const dir = mkdtempSync(join(tmpdir(), 'ferrode-'));
  try {
    const file = join(dir, 'a.ferrode');
    writeFileSync(file, src);
    const { stdout, stderr, status } = spawnSync(process.execPath, ['--no-warnings', cli, 'check', file], {
      encoding: 'utf8',
    });
    return { stdout: stdout.replaceAll(file, 'a'), stderr: stderr.replaceAll(file, 'a'), status };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test('check は、誤りの場所と行を示す', () => {
  const { stderr, status } = check('k: x | bd\r\nh: x | nope\r\n');
  assert.equal(status, 1);
  assert.equal(stderr, 'a:2:8: No transform, sound, fx or parameter named "nope"\n  h: x | nope\n');
});

test('曲に紛れた制御文字を、端末へそのまま出さない', () => {
  // 画面を消す、題を変える、貼り付けの中身を変える、文字の並ぶ向きを変える
  const { stderr } = check('k: x | \x1b[2J\x1b]0;title\x07 \x1b]52;c;eA==\x07 \u202egnp\tend\n');
  // oxlint-disable-next-line no-control-regex
  assert.doesNotMatch(stderr, /[\x00-\x08\x0b-\x1f\x7f-\x9f\u202e]/);
  assert.match(stderr, /\ufffd\[2J/);
  assert.match(stderr, /gnp\tend/);
});
