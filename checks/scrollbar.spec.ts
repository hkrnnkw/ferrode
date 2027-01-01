// スクロールバーが幅を取る環境(Windows や、マウスをつないだ Mac など)。Playwright は、ふだんは隠している
import config from '../playwright.config.ts';
import { blanks, check, code, test, W } from './kit.ts';

test.use({ launchOptions: { ...config.use?.launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('スクロールバーが出る環境でも、境を引いている間に譜面の絵は途切れない', async ({ open }) => {
  const p = await open(1280, 860, 'light');
  await code(p).fill('a: 0 3 5 <7 12> | acid\n');
  await p.click('#apply');
  await p.click('#play');
  await W(p, 300);
  for (const step of [-5, 5]) check(await blanks(p, step), `消えたコマ(${step}px ずつ)`).toEqual([]);
});
