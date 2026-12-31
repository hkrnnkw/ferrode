import { PORT, OUT } from './env.mjs';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/')('playwright');
async function launchEn(o) {
  const b = await chromium.launch(o);
  const n = b.newPage.bind(b);
  b.newPage = async x => {
    const p = await n(x);
    await p.addInitScript(() => {
      if (!localStorage.getItem('ferrode.lang')) localStorage.setItem('ferrode.lang', 'en');
    });
    return p;
  };
  return b;
}
const S = OUT;
const b = await launchEn({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errs = [];
const mk = async (n, w, h, scheme, f) => {
  const p = await b.newPage({ viewport: { width: w, height: h }, colorScheme: scheme });
  p.on('pageerror', e => errs.push(n + ' ' + e.stack.slice(0, 300)));
  await p.goto(`http://localhost:${PORT}/`);
  await p.waitForTimeout(700);
  let r;
  try {
    r = await f(p);
  } catch (e) {
    r = 'FAIL ' + e.message.slice(0, 300);
  }
  await p.screenshot({ path: S + n + '.png' });
  console.log(n, await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), r ?? '');
  await p.close();
};
const ex = async (p, name) => {
  await p.click('#more');
  await p.click(`#examples button:has-text("${name}")`);
};
await Promise.all([
  mk('n1', 1280, 900, 'light', async p => {
    await ex(p, 'Chopped');
    await p.click('#play');
    await p.click('[aria-label="Chop snare"]');
    await p.waitForTimeout(3300);
  }),
  mk('n2', 390, 800, 'light', async p => {
    await p.click('#play');
    await p.click('[aria-label="Chop kick"]');
    await p.waitForTimeout(2300);
  }),
  mk('n3', 720, 900, 'dark', async p => {
    await ex(p, 'Chopped');
    await p.click('#play');
    await p.click('[aria-label="Chop pad_cut"]');
    await p.waitForTimeout(2500);
  }),
  mk('n4', 1280, 900, 'light', async p => {
    await ex(p, 'Half-time');
    await p.click('#play');
    await p.waitForTimeout(1500);
    await p.click('#more');
    await p.waitForTimeout(300);
  }),
  mk('n5', 1280, 900, 'dark', async p => {
    await ex(p, 'Depth');
    await p.click('#play');
    await p.click('#more');
    await p.click('#help');
    await p.waitForTimeout(1500);
    await p.focus('#code');
    await p.keyboard.press('Control+End');
    await p.keyboard.type('mel: 0 3 | reverb');
    await p.waitForTimeout(400);
  }),
]);
console.log(errs);
await b.close();
