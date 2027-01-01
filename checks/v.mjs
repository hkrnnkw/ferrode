// 曲例を鳴らしながら開いて、はみ出しや誤りがないかを見る。画像も残す
import { eq, example, fail, finish, open, overflow, shot } from './kit.mjs';

const mk = async (name, w, h, scheme, f) => {
  const p = await open(w, h, scheme, { lang: 'en' });
  await f(p).catch(e => fail(name, e.message.slice(0, 300)));
  await shot(p, name);
  eq(`${name} はみ出し`, await overflow(p), 0);
  await p.close();
};
await Promise.all([
  mk('n1', 1280, 900, 'light', async p => {
    await example(p, 'Chopped');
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
    await example(p, 'Chopped');
    await p.click('#play');
    await p.click('[aria-label="Chop pad_cut"]');
    await p.waitForTimeout(2500);
  }),
  mk('n4', 1280, 900, 'light', async p => {
    await example(p, 'Half-time');
    await p.click('#play');
    await p.waitForTimeout(1500);
    await p.click('#more');
    await p.waitForTimeout(300);
  }),
  mk('n5', 1280, 900, 'dark', async p => {
    await example(p, 'Depth');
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
await finish();
