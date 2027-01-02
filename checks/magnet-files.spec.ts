// 磁石の画面: ほかのファイルを開いたまま使う
import { runDeed, check, getCode, openExample, getMsg, addNote, takeShot, wait } from './kit.ts';
import { getCalls, waitDone, getKeep, getLine, getSeek, getSide, lift, getTags, test } from './magnet.ts';

test('ほかのファイルを開いたまま、磁石で直す', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await openExample(p, 'Dub kit');
  await wait(p, 200);
  await p.click('#tree li[data-path="dub/tones"]');
  await wait(p, 150);
  await lift(p, 'chord').click();
  await check(p.locator('#magnet'), '磁石へ').toBeVisible();
  await check(p.locator('#tree'), '木もコードも出たまま').toBeVisible();
  await check(getCode(p), '木もコードも出たまま').toBeVisible();
  await wait(p, 300);
  await getSide(p, 'left').click();
  await wait(p, 500);
  await check(getLine(p), '引ける').toHaveText(/tilt -0/);
  await check(getMsg(p), '円に音がある').not.toHaveText(/no file/i);
  await takeShot(p, 'k1');
  await getSeek(p).click();
  await check
    .poll(async () => (await getCalls(p))[0], '依頼に取り込んだファイル')
    .toMatch(/<files>[^]*--- dub\/drums[^]*synth thud[^]*--- dub\/tones[^]*synth slab/);
  await waitDone(p);
  addNote('takes', String(await getTags(p).count()));
  await getKeep(p).click();
  await wait(p, 300);
  await p.click('#to-score');
  await wait(p, 200);
  await check(getCode(p), '開いていたファイルのまま').toHaveValue(/fn wide/);
  await p.click('#tabs .tab[data-path="main"] .name');
  await check(getCode(p), 'main に入る').toHaveValue(/tilt -0/);
  await wait(p);
  await p.keyboard.press('Control+z');
  await check(getCode(p), '取り消せる').not.toHaveValue(/tilt/);
  await p.keyboard.press('Control+Enter');
  await runDeed(p, 'kick', 'chop');
  await wait(p, 200);
  await takeShot(p, 'k2');
});
