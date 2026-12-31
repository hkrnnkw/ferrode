import { PORT, OUT } from './env.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire('/')('playwright');
const S = OUT;
const b = await chromium.launch({
  args: [
    '--autoplay-policy=no-user-gesture-required',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--host-resolver-rules=MAP ferrode.test 127.0.0.1',
    `--unsafely-treat-insecure-origin-as-secure=http://ferrode.test:${PORT}`,
  ],
});
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok ' : 'NG ', n, c ? '' : x);
};
const A = [1, 2].map(i => readFileSync(new URL(`./replies/a${i}.txt`, import.meta.url), 'utf8'));
const only = process.argv[2];
const mk = async (w, h, scheme, mode = 'ok') => {
  const c = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme });
  const p = await c.newPage();
  p.on('pageerror', e => {
    bad++;
    console.log('ERR', e.stack.slice(0, 300));
  });
  p.on('console', m => {
    if (['warning', 'error'].includes(m.type()) && !/GPU stall|fonts|ERR_/.test(m.text())) {
      console.log('LOG', m.text().slice(0, 300));
    }
  });
  await p.addInitScript(
    ([A, mode, fine]) => {
      if (fine) {
        const g = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (k, o) {
          if (o) delete o.failIfMajorPerformanceCaveat;
          return g.call(this, k, o);
        };
      }
      window.calls = [];
      window.claude = {
        use: async k =>
          k === 'sample'
            ? async (q, o) => {
                window.calls.push(q);
                if (mode === 'deny') throw Object.assign(new Error('x'), { code: 'not_granted' });
                if (mode === 'limit') throw Object.assign(new Error('x'), { code: 'rate_limited' });
                const t = /Rewrite/.test(q) ? A[0] : A[1];
                let s = '';
                for (const l of t.split('\n')) {
                  await new Promise((r, j) => {
                    setTimeout(r, 250);
                    o.signal.addEventListener('abort', () => j(Object.assign(new Error('c'), { code: 'cancelled' })));
                  });
                  s += l + '\n';
                  o.onText({ text: s, delta: l });
                }
                return { text: t, truncated: false };
              }
            : { save: async () => {} },
      };
    },
    [A, mode, !!process.env.FINE],
  );
  await p.goto(`http://ferrode.test:${PORT}/`);
  await p.waitForTimeout(700);
  return p;
};
const msg = p => p.textContent('#msg');
const code = p => p.inputValue('#code');
const W = (p, t = 120) => p.waitForTimeout(t);
const line = p => p.textContent('#pull .line');
const names = p => p.$$eval('#magnet .tag', l => l.length);
const me = p =>
  p
    .locator('#magnet .me')
    .boundingBox()
    .then(r => [r.x + r.width / 2, r.y + r.height / 2]);
const tag = (p, i) =>
  p.evaluate(i => {
    const t = document.querySelectorAll('#magnet .tag')[i];
    const s = document.querySelector('#magnet .stage').getBoundingClientRect();
    const r = t.getBoundingClientRect();
    const L = t.style.right !== '';
    return [L ? r.right + 10 + R() : r.left - 10 - R(), r.top + r.height / 2];
    function R() {
      return s.width < 700 ? 27 : Math.max(34, Math.min(50, s.height * 0.095));
    }
  }, i);
const done = async p => {
  await p.waitForFunction(
    () => !document.querySelector('#magnet .seek[aria-pressed=true],#magnet .chips [aria-pressed=true]'),
    null,
    { timeout: 15000 },
  );
  await W(p, 400);
};
const glide = async (p, v) => {
  await p.waitForFunction(v => document.querySelector('#magnet .me').textContent === v, v, { timeout: 8000 });
  await W(p, 150);
};
const jobs = {
  files: async () => {
    const p = await mk(1280, 860, 'light');
    p.setDefaultTimeout(5000);
    await p.click('#more');
    await p.click('#examples button:has-text("Dub kit")');
    await W(p, 200);
    await p.click('#tree li[data-path="dub/tones"]');
    await W(p, 150);
    await p.click('li[data-name="chord"] .spark');
    await W(p, 300);
    ok('磁石へ', await p.isVisible('#magnet'));
    ok('木は隠れる', !(await p.isVisible('#tree')));
    await p.click('#magnet .side.left');
    await W(p, 500);
    ok('引ける', /tilt -0/.test(await line(p)), await line(p));
    ok(
      '円に音がある',
      await p.evaluate(() => !/no file/i.test(document.querySelector('#msg').textContent)),
      await msg(p),
    );
    await p.screenshot({ path: S + 'k1.png' });
    await p.click('#magnet .seek');
    await W(p, 300);
    const q = await p.evaluate(() => calls[0]);
    ok('依頼に取り込んだファイル', /<files>[^]*--- dub\/drums[^]*synth thud[^]*--- dub\/tones[^]*synth slab/.test(q));
    await done(p);
    console.log('takes', await names(p));
    await p.click('#pull .keep');
    await W(p, 300);
    await p.click('#to-score');
    await W(p, 200);
    ok('開いていたファイルのまま', /fn wide/.test(await code(p)));
    await p.click('#tabs .tab[data-path="main"] .name');
    await W(p);
    ok('main に入る', /tilt -0/.test(await code(p)), await code(p));
    await p.keyboard.press('Control+z');
    await W(p, 100);
    ok('取り消せる', !/tilt/.test(await code(p)));
    await p.keyboard.press('Control+Enter');
    await p.click('li[data-name="kick"] .chop');
    await W(p, 200);
    await p.screenshot({ path: S + 'k2.png' });
  },
};
await Promise.all(
  Object.entries(jobs)
    .filter(([k]) => !only || k === only)
    .map(([k, f]) =>
      f().catch(e => {
        bad++;
        console.log('FAIL', k, e.message.slice(0, 500));
      }),
    ),
);
console.log('bad', bad);
await b.close();
