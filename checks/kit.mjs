// 画面の検査に共通の道具。通ったか(ok・eq)を数え、最後に finish() で「bad 数」を出す。run.mjs はその行を読む
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = createRequire('/')('playwright');

// 番号と画像の置き場は run.mjs が渡す
export const PORT = process.env.FERRODE_PORT ?? 4321;
const SHOTS = process.env.FERRODE_SHOTS ?? join(tmpdir(), 'ferrode-checks');
mkdirSync(SHOTS, { recursive: true });

export const browser = await chromium.launch({
  args: [
    '--autoplay-policy=no-user-gesture-required',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--host-resolver-rules=MAP ferrode.test 127.0.0.1',
    `--unsafely-treat-insecure-origin-as-secure=http://ferrode.test:${PORT}`,
  ],
});

let bad = 0;
export const fail = (...what) => {
  bad++;
  console.log('NG ', ...what);
};
/** c が真なら通る。外れたときは、手がかりの x を出す */
export const ok = (name, c, x = '') => (c ? console.log('ok ', name) : fail(name, x));
/** a が w と同じなら通る */
export const eq = (name, a, w) =>
  ok(name, JSON.stringify(a) === JSON.stringify(w), `${JSON.stringify(a)} want ${JSON.stringify(w)}`);

/** 画面を 1 つ開く。中で起きた誤りは、どれも不合格に数える。init は読み込みの前に画面の中で動かす [関数, 引数] */
export async function open(width, height, colorScheme, { lang, init, host = 'localhost' } = {}) {
  const c = await browser.newContext({ viewport: { width, height }, colorScheme });
  const p = await c.newPage();
  p.on('pageerror', e => fail('ERR', e.message, e.stack.slice(0, 400)));
  p.on('console', m => {
    if (['warning', 'error'].includes(m.type()) && !/GPU stall|fonts|ERR_/.test(m.text()))
      console.log('LOG', m.text().slice(0, 300));
  });
  if (lang)
    await p.addInitScript(l => {
      if (!localStorage.getItem('ferrode.lang')) localStorage.setItem('ferrode.lang', l);
    }, lang);
  if (init) await p.addInitScript(...init);
  await p.goto(`http://${host}:${PORT}/`);
  await p.waitForTimeout(700);
  return p;
}

/** 名前の付いた検査を並べて走らせる。引数に名前があれば、それだけ */
export async function runJobs(jobs) {
  const only = process.argv[2];
  const run = ([name, job]) => job().catch(e => fail('FAIL', name, e.message.slice(0, 500)));
  await Promise.all(
    Object.entries(jobs)
      .filter(([name]) => !only || name === only)
      .map(run),
  );
  await finish();
}
export async function finish() {
  console.log('bad', bad);
  await browser.close();
}

export const code = p => p.inputValue('#code');
export const msg = p => p.textContent('#msg');
export const W = (p, ms = 120) => p.waitForTimeout(ms);
export const shot = (p, name) => p.screenshot({ path: join(SHOTS, `${name}.png`) });
/** 横にはみ出している幅 */
export const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
export const example = async (p, name) => {
  await p.click('#more');
  await p.click(`#examples button:has-text("${name}")`);
};
