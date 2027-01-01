// くり返しと、外観の切り替え
import { readFileSync } from 'node:fs';
import { check, code, fits, msg, shot, test, W } from './kit.ts';

test('くり返し: 範囲を選ぶ・広げる・移る・外す', async ({ open }) => {
  const p = await open(1280, 900, 'light', { lang: 'en' });
  await p.focus('#code');
  await p.keyboard.press('Control+a');
  await p.keyboard.insertText('tempo 300\nk: bd*4\nm: <0 1 2 3 4 5 6 7> | pluck\n');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+Shift+Enter');
  const src = await code(p).inputValue();
  const bar = () => p.evaluate(() => Number(document.querySelector('#pos')?.firstChild?.nodeValue));
  /** ms の間に鳴った小節 */
  const seen = async (ms: number) => {
    const s = new Set<number>();
    const t = Date.now();
    while (Date.now() - t < ms) {
      s.add(await bar());
      await W(p, 25);
    }
    return [...s].sort((a, b) => a - b);
  };
  const until = async (f: (bar: number) => boolean) => {
    for (let i = 0; i < 400 && !f(await bar()); i++) await W(p, 15);
  };
  /** 小節の番号を、i から j までドラッグする。j がなければ押すだけ */
  const ruler = async (i: number, j?: number) => {
    const r = await p.locator('#ruler').boundingBox();
    if (!r) throw new Error('小節の番号がない');
    const x = (k: number) => r.x + (r.width * (k + 0.5)) / 4;
    const y = r.y + 15;
    await p.mouse.move(x(i), y);
    await p.mouse.down();
    if (j !== undefined) await p.mouse.move(x(j), y, { steps: 4 });
    await p.mouse.up();
  };
  /** 知らせに書いてある小節 */
  const told = async () => Number((await msg(p).textContent())?.match(/\d+/)?.[0]);

  await p.click('.again');
  await check(msg(p), '止まったまま押す').toHaveText('Looping bars 1–4');
  await p.click('.again');
  await check(msg(p), '外す').toHaveText('Loop off');
  await ruler(1, 2);
  await check(msg(p), '止まったまま番号をドラッグ').toHaveText('Looping bars 2–3');
  await check.poll(bar, '始まりの表示').toBe(2);
  await p.click('#play');
  await W(p, 200);
  check(await seen(3000), '選んだ小節だけ').toEqual([2, 3]);
  await p.keyboard.press('Control+Shift+Period');
  await check(msg(p), 'キーで外す').toHaveText('Loop off');
  await until(b => b >= 6);
  await p.click('#loop [value="1"]');
  const n = await told();
  await W(p, 900);
  check(await seen(1800), 'いまの1小節').toEqual([n]);
  await p.click('#loop [value="4"]');
  const a = Math.floor((n - 1) / 4) * 4 + 1;
  await check(msg(p), '4に広げる').toHaveText(`Looping bars ${a}–${a + 3}`);
  await W(p, 900);
  check(await seen(4200), '4小節').toEqual([a, a + 1, a + 2, a + 3]);
  await until(b => b === a + 1);
  await W(p, 100);
  await shot(p, 'l1');
  await check(code(p), '文字は変わらない').toHaveValue(src);
  await p.click('.again');
  await until(b => b % 4 === 2);
  await ruler(3);
  const to = await told();
  await W(p, 1000);
  check(await seen(1500), '先の小節を押すと移る').toEqual([to]);
  await ruler(3);
  await check(msg(p), '同じ小節で外れる').toHaveText('Loop off');
});

/** 暗い画面の地の色。color.css の色見本から取る */
const dark = (() => {
  const css = readFileSync(new URL('../app/style/color.css', import.meta.url), 'utf8');
  const role = /\[data-theme='dark'\] \{[^}]*--page: var\(--([\w-]+)\)/.exec(css)?.[1];
  const hex = new RegExp(`--${role}: #(\\w{6});`).exec(css)?.[1] ?? '';
  return `rgb(${[0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
})();

test('外観: 選んだものが残り、Auto は表示側に従う', async ({ open }) => {
  const p = await open(1280, 900, 'light', { lang: 'en' });
  const theme = () => p.evaluate(() => document.documentElement.dataset.theme ?? null);
  await check.poll(theme, 'Auto').toBe(null);
  await p.click('#more');
  await W(p, 150);
  await p.click('#look [value=dark]');
  await check.poll(theme, 'Dark').toBe('dark');
  await check(p.locator('html'), 'Dark の配色').toHaveCSS('color-scheme', 'dark');
  await check(p.locator('body'), 'Dark の地の色').toHaveCSS('background-color', dark);
  await shot(p, 'l2');
  await p.reload();
  await W(p, 400);
  await check.poll(theme, '開き直しても残る').toBe('dark');
  await p.evaluate(() => (document.documentElement.dataset.theme = 'light'));
  await W(p, 60);
  await check.poll(theme, '表示側が変えても選んだ外観').toBe('dark');
  await p.click('#more');
  await p.click('#look [value=auto]');
  await check.poll(theme, 'Auto に戻すと表示側に従う').toBe('light');
});

test('狭い画面でくり返す', async ({ open }) => {
  const p = await open(390, 800, 'light', { lang: 'en' });
  await p.click('#play');
  await p.click('#loop [value="2"]');
  await W(p, 2600);
  await shot(p, 'l3');
  await fits(p);
});
