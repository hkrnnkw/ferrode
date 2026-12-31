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
const W = (p, t) => p.waitForTimeout(t);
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
  main: async () => {
    const p = await mk(1280, 860, 'light');
    const c0 = await code(p);
    ok('切り替えが見える', await p.isVisible('#to-magnet'));
    await p.click('li[data-name="bass"] .spark');
    await W(p, 300);
    ok('磁石が開く', (await p.isVisible('#magnet .stage')) && (await p.isHidden('#score')));
    ok('開くだけでは頼まない', (await p.evaluate(() => calls.length)) === 0);
    await p.screenshot({ path: S + 'm0.png' });
    await p.click('#magnet .side.left');
    await W(p, 400);
    await p.click('#magnet .seek');
    await W(p, 150);
    await p.screenshot({ path: S + 'm1.png' });
    await done(p);
    ok('4つ', (await names(p)) === 4, await names(p));
    ok('一度だけ', (await p.evaluate(() => calls.length)) === 1);
    ok('向きが頼みになる', await p.evaluate(() => /darker/.test(calls[0])));
    ok('案が来たら中央', (await p.textContent('#magnet .me')) === '' && (await p.isDisabled('#pull .keep')));
    await p.screenshot({ path: S + 'm2.png' });
    const m = await me(p);
    const t = await tag(p, 0);
    await p.mouse.move(...m);
    await p.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await p.mouse.move(m[0] + ((t[0] - m[0]) * 0.6 * i) / 12, m[1] + ((t[1] - m[1]) * 0.6 * i) / 12);
      await W(p, 40);
    }
    await W(p, 200);
    ok('途中は toward', /toward 0\.\d+ \(/.test(await line(p)), await line(p));
    ok('文字は同じ', (await code(p)) === c0);
    await p.screenshot({ path: S + 'm3.png' });
    await p.mouse.up();
    await W(p, 900);
    ok('鳴り始める', await p.evaluate(() => document.body.classList.contains('on')));
    console.log(await msg(p));
    await p.click('#to-score');
    await W(p, 500);
    ok('譜面でも Keep', await p.isVisible('#pull .keep'));
    await p.screenshot({ path: S + 'm4.png' });
    await p.click('#pull .keep');
    const c1 = await code(p);
    ok('途中で Keep', /toward/.test(c1) && c1 !== c0);
    ok('帯が消える', await p.isHidden('#pull'));
    await p.click('#to-magnet');
    await W(p, 400);
    ok('前の形が残る', await p.$$eval('#magnet .tag', l => l.some(x => /前の形/.test(x.textContent))));
    await p.screenshot({ path: S + 'm5.png' });
    await p.locator('#magnet .tag', { hasText: '前の形' }).click();
    await glide(p, '100');
    await p.click('#pull .keep');
    ok('前の形で元通り', (await code(p)) === c0, await code(p));
    await p.keyboard.press('Control+z');
    await W(p, 300);
    ok('磁石のまま取り消し', /toward/.test(await code(p)) && /toward/.test(await line(p)));
    await p.keyboard.press('Control+z');
    await W(p, 300);
    ok('もう一度取り消し', (await code(p)) === c0);
    await p.locator('#magnet .tag').first().click();
    await glide(p, '100');
    ok(
      '100% は案そのもの',
      !/toward/.test(await line(p)) && (await p.textContent('#magnet .me')) === '100',
      await line(p),
    );
    await p.screenshot({ path: S + 'm6.png' });
    await p.keyboard.press('Escape');
    await glide(p, '');
    ok('Esc で中央', (await p.isDisabled('#pull .keep')) && (await code(p)) === c0);
    await p.keyboard.press('Escape');
    ok('もう一度で譜面', await p.isVisible('#score'));
  },
  part: async () => {
    const p = await mk(1280, 860, 'dark');
    await p.click('#more');
    await p.click('#examples button:has-text("Two-step")');
    await W(p, 200);
    const c0 = await code(p);
    const at = c0.indexOf('\norgans');
    await p.evaluate(i => {
      const c = document.querySelector('#code');
      c.focus();
      c.setSelectionRange(i, i);
    }, at);
    await p.keyboard.type('\n# a small bell answer');
    await p.keyboard.press('Control+k');
    await W(p, 100);
    await done(p);
    ok('注釈の注文', await p.evaluate(() => /asks for this: "a small bell answer"/.test(calls[0])));
    ok('案が並ぶ', (await names(p)) >= 3, await names(p));
    await p.screenshot({ path: S + 'm7.png' });
    await p.keyboard.press('Tab');
    await p.locator('#magnet .tag').first().click();
    await W(p, 450);
    await p.screenshot({ path: S + 'm8.png' });
    await glide(p, '100');
    await p.click('#pull .keep');
    const c = await code(p);
    ok(
      '注釈の下に入る',
      /# a small bell answer\n\w+:/.test(c),
      c.slice(c.indexOf('# a small') - 80, c.indexOf('# a small') + 300) + '\n...' + (c === c0),
    );
    await W(p, 300);
    ok('新しいトラックが選ばれる', (await p.$eval('#magnet .tabs [aria-pressed=true]', b => b.textContent)) !== 'Part');
    await p.screenshot({ path: S + 'm9.png' });
  },
  small: async () => {
    const p = await mk(390, 800, 'light');
    await p.screenshot({ path: S + 'ma.png' });
    await p.click('li[data-name="bass"] .spark');
    await p.click('#magnet .side.up');
    await W(p, 400);
    await p.click('#magnet .seek');
    await done(p);
    ok('390 4つ', (await names(p)) === 4);
    await p.locator('#magnet .tag').nth(1).click();
    await W(p, 500);
    ok('390 はみ出し0', (await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)) === 0);
    await p.screenshot({ path: S + 'mb.png' });
    await p.click('#to-score');
    await W(p, 300);
    await p.screenshot({ path: S + 'mc.png' });
  },
  err: async () => {
    const p = await mk(900, 800, 'light', 'deny');
    await p.click('li[data-name="kick"] .spark');
    await p.click('#magnet .side.up');
    await W(p, 400);
    await p.click('#magnet .seek');
    await W(p, 300);
    ok('断られたら譜面へ', (await p.isVisible('#score')) && (await p.isHidden('#views')));
    const q = await mk(900, 800, 'light', 'limit');
    await q.click('#to-magnet');
    await W(q, 200);
    await q.click('#magnet .side.up');
    await W(q, 400);
    await q.click('#magnet .seek');
    await W(q, 300);
    ok('上限の知らせ', /上限/.test(await msg(q)), await msg(q));
    ok('自動で繰り返さない', (await q.evaluate(() => calls.length)) === 1);
    const r = await mk(1024, 700, 'light');
    await r.click('#to-magnet');
    await W(r, 200);
    await r.click('#magnet .side.right');
    await W(r, 400);
    await r.click('#magnet .seek');
    await W(r, 400);
    await r.click('#magnet .seek');
    await W(r, 200);
    ok('もう一度で止まる', /止め/.test(await msg(r)), await msg(r));
    await r.screenshot({ path: S + 'md.png' });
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
