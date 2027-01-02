// 変数は書き換えない(引数と var は lint が調べる)。値が変わるものは、関数の戻り値か、持ち主のはっきりしたクラスの欄にする
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';

/** 1 サンプルごとに値を進める所は、速さのために let を使う */
const SOUND = /^src\/dsp\//;
/** 変数を作る let。for の数え上げと、英語の文の中の let は除く */
const LET = /(?<!\bfor \()\blet (?:[[{]|[\w$]+\s*(?:[:=;,]|$))/;

test('let は、for の数え上げと音の計算だけで使う', () => {
  assert.ok(LET.test('  let a = 0;') && LET.test('export let a: T;') && LET.test('if (x) { let [a] = b; }'));
  assert.ok(!LET.test('for (let i = 0; i < n; i++)') && !LET.test("say('Pull it and let go. Then wait')"));
  const files = globSync('{app,bin,edge,scripts,src}/**/*.ts').filter(f => !SOUND.test(f.replaceAll('\\', '/')));
  assert.ok(files.length > 50);
  const found = files.flatMap(f =>
    readFileSync(f, 'utf8')
      .split('\n')
      .flatMap((l, i) => (LET.test(l) ? [`${f}:${i + 1} ${l.trim()}`] : [])),
  );
  assert.deepEqual(found, []);
});
