// 曲例を鳴らしながら開いて、はみ出しや誤りがないかを見る。画像も残す
import { example, fits, shot, test, W } from './kit.ts';

test('切り分けの曲を鳴らし、帯を開く', async ({ open }) => {
  const p = await open(1280, 900, 'light', { lang: 'en' });
  await example(p, 'Chopped break');
  await p.click('#play');
  await p.click('[aria-label="Chop snare"]');
  await W(p, 3300);
  await shot(p, 'n1');
  await fits(p);
});
test('狭い画面で鳴らし、帯を開く', async ({ open }) => {
  const p = await open(390, 800, 'light', { lang: 'en' });
  await p.click('#play');
  await p.click('[aria-label="Chop kick"]');
  await W(p, 2300);
  await shot(p, 'n2');
  await fits(p);
});
test('中くらいの暗い画面で鳴らし、帯を開く', async ({ open }) => {
  const p = await open(720, 900, 'dark', { lang: 'en' });
  await example(p, 'Chopped break');
  await p.click('#play');
  await p.click('[aria-label="Chop pad_cut"]');
  await W(p, 2500);
  await shot(p, 'n3');
  await fits(p);
});
test('鳴らしながらメニューを開く', async ({ open }) => {
  const p = await open(1280, 900, 'light', { lang: 'en' });
  await example(p, 'Trapdoor');
  await p.click('#play');
  await W(p, 1500);
  await p.click('#more');
  await W(p, 300);
  await shot(p, 'n4');
  await fits(p);
});
test('早見表を開いたまま書く', async ({ open }) => {
  const p = await open(1280, 900, 'dark', { lang: 'en' });
  await example(p, 'Depth');
  await p.click('#play');
  await p.click('#more');
  await p.click('#help');
  await W(p, 1500);
  await p.focus('#code');
  await p.keyboard.press('Control+End');
  await p.keyboard.type('mel: 0 3 | reverb');
  await W(p, 400);
  await shot(p, 'n5');
  await fits(p);
});
