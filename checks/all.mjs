// どの曲例のどのトラックも、磁石で引いた結果が読める文になる
import { compile } from '../src/lang/compile.js';
import { EXAMPLES } from '../examples/index.js';
import { lineOf, pour, splice, placeTake } from '../app/ask.js';
let n = 0;
let bad = 0;
for (const e of EXAMPLES) {
  const pg = compile(e.code, null, new Map(Object.entries(e.files ?? {}))).program;
  for (const t of pg.tracks.values()) {
    if (t.bus) continue;
    for (const [x, y] of [
      [0.5, 0.5],
      [-0.5, -0.5],
      [1, -1],
    ]) {
      n++;
      const line = lineOf(e.code, t.name);
      const s = splice(e.code, placeTake(e.code, { name: t.name, code: pour(line, x, y) }, {}));
      const r = compile(s, null, new Map(Object.entries(e.files ?? {})));
      if (r.errors.length || !/density/.test(s)) {
        bad++;
        console.log(e.name, t.name, r.errors[0]?.message, pour(line, x, y).slice(-80));
      }
    }
  }
}
console.log('all', n, 'bad', bad);
