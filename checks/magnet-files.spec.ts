// 磁石の画面: ほかのファイルを開いたまま使う
import { check, code, example, msg, note, shot, W } from './kit.ts';
import { calls, done, keep, line, seek, side, spark, tags, test } from './magnet.ts';

test('ほかのファイルを開いたまま、磁石で直す', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await example(p, 'Dub kit');
  await W(p, 200);
  await p.click('#tree li[data-path="dub/tones"]');
  await W(p, 150);
  await spark(p, 'chord').click();
  await check(p.locator('#magnet'), '磁石へ').toBeVisible();
  await check(p.locator('#tree'), '木もコードも出たまま').toBeVisible();
  await check(code(p), '木もコードも出たまま').toBeVisible();
  await W(p, 300);
  await side(p, 'left').click();
  await W(p, 500);
  await check(line(p), '引ける').toHaveText(/tilt -0/);
  await check(msg(p), '円に音がある').not.toHaveText(/no file/i);
  await shot(p, 'k1');
  await seek(p).click();
  await check
    .poll(async () => (await calls(p))[0], '依頼に取り込んだファイル')
    .toMatch(/<files>[^]*--- dub\/drums[^]*synth thud[^]*--- dub\/tones[^]*synth slab/);
  await done(p);
  note('takes', String(await tags(p).count()));
  await keep(p).click();
  await W(p, 300);
  await p.click('#to-score');
  await W(p, 200);
  await check(code(p), '開いていたファイルのまま').toHaveValue(/fn wide/);
  await p.click('#tabs .tab[data-path="main"] .name');
  await check(code(p), 'main に入る').toHaveValue(/tilt -0/);
  await W(p);
  await p.keyboard.press('Control+z');
  await check(code(p), '取り消せる').not.toHaveValue(/tilt/);
  await p.keyboard.press('Control+Enter');
  await p.click('li[data-name="kick"] .chop');
  await W(p, 200);
  await shot(p, 'k2');
});
