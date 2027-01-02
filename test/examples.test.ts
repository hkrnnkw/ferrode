import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES, type Example } from '../examples/index.ts';
import { checkTake, lean, findLine, placeTake, pour, splice } from '../app/ask.ts';
import { analyze } from '../src/lang/assist.ts';
import { compile } from '../src/lang/compile.ts';

const getFiles = (e: Example) => new Map(Object.entries(e.files ?? {}));
/** バスを除いたトラックの名前 */
const listTracks = (e: Example) =>
  [...compile(e.code, null, getFiles(e)).program.tracks.values()].filter(t => !t.bus).map(t => t.name);

test('どの曲例のどのトラックも、磁石で引いた結果が読める文になる', () => {
  const bad: string[] = [];
  let n = 0;
  for (const e of EXAMPLES)
    for (const name of listTracks(e))
      for (const [x, y] of [
        [0.5, 0.5],
        [-0.5, -0.5],
        [1, -1],
      ]) {
        n++;
        const text = pour(findLine(e.code, name)!, x, y);
        const song = splice(e.code, placeTake(e.code, { name, code: text }));
        const { errors } = compile(song, null, getFiles(e));
        if (errors.length || !/density/.test(song)) bad.push(`${e.name} ${name}: ${errors[0]?.message} ${text}`);
      }
  assert.ok(n > 100, String(n));
  assert.deepEqual(bad, []);
});

test('曲例のトラックどうしを半分ずつ混ぜた文は、どれも案として通る', () => {
  const bad: string[] = [];
  let n = 0;
  for (const e of EXAMPLES) {
    const files = getFiles(e);
    const { program } = analyze(e.code, null, files);
    const names = listTracks(e);
    for (const a of names)
      for (const b of names.slice(0, 4)) {
        if (a === b) continue;
        n++;
        const other = { name: a, code: findLine(e.code, b)!.replace(/^([-!]?)\s*[^:\s]+/, a) };
        const text = lean(findLine(e.code, a), [other], [0.5], program)!;
        if (!checkTake(e.code, { code: text, note: '' }, { name: a, files }))
          bad.push(`${e.id} ${a} ${b}: ${analyze(text).errors[0]?.message} ${text}`);
      }
  }
  assert.ok(n > 100, String(n));
  assert.deepEqual(bad, []);
});
