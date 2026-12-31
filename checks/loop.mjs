// くり返しと、外観の切り替え
import { eq, finish, msg, open, overflow, shot } from './kit.mjs';

const p = await open(1280, 900, 'light', { lang: 'en' });
await p.focus('#code');
await p.keyboard.press('Control+a');
await p.keyboard.insertText('tempo 300\nk: bd*4\nm: <0 1 2 3 4 5 6 7> | pluck\n');
await p.keyboard.press('Escape');
await p.keyboard.press('Control+Shift+Enter');
const src = await p.inputValue('#code');
const bar = () => p.evaluate(() => Number(document.querySelector('#pos').firstChild.data));
const seen = async ms => {
  const s = new Set();
  const t = Date.now();
  while (Date.now() - t < ms) {
    s.add(await bar());
    await p.waitForTimeout(25);
  }
  return [...s].sort((a, b) => a - b);
};
const until = async f => {
  for (let i = 0; i < 400 && !f(await bar()); i++) await p.waitForTimeout(15);
};
const ruler = async (i, j) => {
  const r = await p.locator('#ruler').boundingBox();
  const x = k => r.x + (r.width * (k + 0.5)) / 4;
  const y = r.y + 15;
  await p.mouse.move(x(i), y);
  await p.mouse.down();
  if (j !== undefined) await p.mouse.move(x(j), y, { steps: 4 });
  await p.mouse.up();
};
await p.click('.again');
eq('止まったまま押す', await msg(p), 'Looping bars 1–4');
await p.click('.again');
eq('外す', await msg(p), 'Loop off');
await ruler(1, 2);
eq('止まったまま番号をドラッグ', await msg(p), 'Looping bars 2–3');
await p.waitForTimeout(80);
eq('始まりの表示', await bar(), 2);
await p.click('#play');
await p.waitForTimeout(200);
eq('選んだ小節だけ', await seen(3000), [2, 3]);
await p.keyboard.press('Control+Shift+Period');
eq('キーで外す', await msg(p), 'Loop off');
await until(b => b >= 6);
await p.click('#loop [value="1"]');
const m = await msg(p);
const n = Number(m.match(/\d+/)[0]);
await p.waitForTimeout(900);
eq('いまの1小節 ' + m, await seen(1800), [n]);
await p.click('#loop [value="4"]');
const a = Math.floor((n - 1) / 4) * 4 + 1;
eq('4に広げる', await msg(p), `Looping bars ${a}–${a + 3}`);
await p.waitForTimeout(900);
eq('4小節', await seen(4200), [a, a + 1, a + 2, a + 3]);
await until(b => b === a + 1);
await p.waitForTimeout(100);
await shot(p, 'l1');
eq('文字は変わらない', await p.inputValue('#code'), src);
await p.click('.again');
await until(b => b % 4 === 2);
await ruler(3);
const t = await msg(p);
await p.waitForTimeout(1000);
eq('先の小節を押すと移る ' + t, await seen(1500), [Number(t.match(/\d+/)[0])]);
await ruler(3);
eq('同じ小節で外れる', await msg(p), 'Loop off');
await p.click('#play');
// 外観
const th = () =>
  p.evaluate(() => [document.documentElement.dataset.theme ?? null, getComputedStyle(document.body).backgroundColor]);
eq('Auto', (await th())[0], null);
await p.click('#more');
await p.waitForTimeout(150);
await p.click('#look [value=dark]');
await p.waitForTimeout(150);
eq('Dark', await th(), ['dark', 'rgb(22, 22, 21)']);
await shot(p, 'l2');
await p.reload();
await p.waitForTimeout(400);
eq('開き直しても残る', (await th())[0], 'dark');
await p.evaluate(() => (document.documentElement.dataset.theme = 'light'));
await p.waitForTimeout(60);
eq('表示側が変えても選んだ外観', (await th())[0], 'dark');
await p.click('#more');
await p.click('#look [value=auto]');
eq('Auto に戻すと表示側に従う', (await th())[0], 'light');
const q = await open(390, 800, 'light', { lang: 'en' });
await q.click('#play');
await q.click('#loop [value="2"]');
await q.waitForTimeout(2600);
await shot(q, 'l3');
eq('はみ出し', await overflow(q), 0);
await finish();
