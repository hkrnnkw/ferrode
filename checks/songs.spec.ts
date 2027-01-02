// 曲例を鳴らしながら開いて、はみ出しや誤りがないかを見る。画像も残す
import { runDeed, openExample, checkFit, takeShot, test, wait } from './kit.ts';

test('切り分けの曲を鳴らし、帯を開く', async ({ open }) => {
  const p = await open(1280, 900, 'light', { lang: 'en' });
  await openExample(p, 'Chopped break');
  await p.click('#play');
  await runDeed(p, 'snare', 'chop');
  await wait(p, 3300);
  await takeShot(p, 'n1');
  await checkFit(p);
});
test('狭い画面で鳴らし、帯を開く', async ({ open }) => {
  const p = await open(390, 800, 'light', { lang: 'en' });
  await p.click('#play');
  await runDeed(p, 'kick', 'chop');
  await wait(p, 2300);
  await takeShot(p, 'n2');
  await checkFit(p);
});
test('中くらいの暗い画面で鳴らし、帯を開く', async ({ open }) => {
  const p = await open(720, 900, 'dark', { lang: 'en' });
  await openExample(p, 'Chopped break');
  await p.click('#play');
  await runDeed(p, 'pad_cut', 'chop');
  await wait(p, 2500);
  await takeShot(p, 'n3');
  await checkFit(p);
});
test('鳴らしながらメニューを開く', async ({ open }) => {
  const p = await open(1280, 900, 'light', { lang: 'en' });
  await openExample(p, 'Trapdoor');
  await p.click('#play');
  await wait(p, 1500);
  await p.click('#more');
  await wait(p, 300);
  await takeShot(p, 'n4');
  await checkFit(p);
});
test('早見表を開いたまま書く', async ({ open }) => {
  const p = await open(1280, 900, 'dark', { lang: 'en' });
  await openExample(p, 'Depth');
  await p.click('#play');
  await p.click('#more');
  await p.click('#help');
  await wait(p, 1500);
  await p.focus('#code');
  await p.keyboard.press('Control+End');
  await p.keyboard.type('mel: 0 3 | reverb');
  await wait(p, 400);
  await takeShot(p, 'n5');
  await checkFit(p);
});
