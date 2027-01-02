import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from '../src/lang/compile.ts';
import { EXAMPLES } from '../examples/index.ts';

/** 試すコード。出どころ、文字、取り込むファイル */
type Piece = [from: string, code: string, files?: Record<string, string>];

test('文書と曲例のコードには誤りがない', () => {
  const blocks = ['README.md', 'docs/LANGUAGE.md']
    .flatMap(f =>
      [...readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').matchAll(/^```(\w*)\n([\s\S]*?)^```/gm)]
        .filter(m => !m[1])
        .map((m): Piece => [f, m[2]]),
    )
    .filter(([, c]) => /[:=]/.test(c) && !c.includes('─'));
  assert.ok(blocks.length >= 7);
  // 断片の例が名前だけ参照しているトラックを補う
  const LIB = {
    'synths/lead': 'fn half(x) = x*0.5\nsynth wob(rate=3) = saw(freq) | amp(perc)\nsynth glass = sine(freq)',
    'fx/space': 'fx canyon(back=0.6) = in * back',
  };
  const stub = '\nkick: bd\npad: 0\nhat: hh';
  for (const [f, code, files = LIB] of [...blocks, ...EXAMPLES.map((e): Piece => [e.name, e.code, e.files])]) {
    const own = new Set([...code.matchAll(/^[-!]?([\p{L}_][\p{L}\p{N}_]*)\s*:/gmu)].map(m => m[1]));
    const { errors } = compile(
      code +
        stub
          .split('\n')
          .filter(l => l && !own.has(l.split(':')[0]))
          .map(l => `\n${l}`)
          .join(''),
      null,
      new Map(Object.entries(files)),
    );
    assert.deepEqual(
      errors.map(e => e.message),
      [],
      `${f}\n${code}`,
    );
  }
});
