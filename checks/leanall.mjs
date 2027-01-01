// 曲例のトラックどうしを半分ずつ混ぜた文(toward)が、どれも案として通る
import { EXAMPLES } from '../examples/index.js';
import { analyze } from '../src/lang/assist.js';
import { lineOf, lean, checkTake } from '../app/ask.js';
let n = 0;
let bad = 0;
const own = EXAMPLES.map(x => ({ x, pg: analyze(x.code, null, new Map(Object.entries(x.files ?? {}))).program }));
for (const { x, pg } of own) {
  const names = [...pg.tracks.values()].filter(t => !t.bus).map(t => t.name);
  for (const a of names)
    for (const b of names.slice(0, 4))
      if (a !== b) {
        const t = { name: a, code: lineOf(x.code, b).replace(/^([-!]?)\s*[^:\s]+/, a), note: '' };
        const line = lineOf(x.code, a);
        n++;
        const text = lean(line, [t], [0.5], pg);
        if (!checkTake(x.code, { code: text, note: '' }, { name: a, files: new Map(Object.entries(x.files ?? {})) })) {
          bad++;
          if (bad < 6) console.log(x.id, a, b, analyze(text, null).errors[0]?.message, text.slice(-160));
        }
      }
}
console.log('mixes', n, 'bad', bad);
