// 磁石の画面: 頼む・引く・残す・戻す、新しいパート、狭い画面、頼めないとき
import { check, getCode, openExample, checkFit, getMsg, addNote, takeShot, wait } from './kit.ts';
import {
  getCalls,
  getCircle,
  waitDone,
  glide,
  getKeep,
  getLine,
  getMe,
  getSeek,
  getSide,
  lift,
  getTag,
  getTags,
  test,
  enter,
} from './magnet.ts';

test('頼む・引く・残す・戻す', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  const c0 = await getCode(p).inputValue();
  await lift(p, 'bass').click();
  await wait(p, 300);
  await check(p.locator('#magnet .stage'), '磁石が開く').toBeVisible();
  await check(p.locator('#score'), '磁石が開く').toBeHidden();
  await check(getCode(p), 'コードは出たまま').toBeVisible();
  await check(p.locator('#pull'), '寄せるまで下書きは出ない').toBeHidden();
  check(await getCalls(p), '開くだけでは頼まない').toHaveLength(0);
  await takeShot(p, 'm0');
  await getSide(p, 'left').click();
  await wait(p, 400);
  await getSeek(p).click();
  await wait(p, 150);
  await takeShot(p, 'm1');
  await waitDone(p);
  await check(getTags(p), '4つ').toHaveCount(4);
  const asked = await getCalls(p);
  check(asked, '一度だけ').toHaveLength(1);
  check(asked[0], '向きが頼みになる').toMatch(/darker/);
  await check(getCircle(p), '案が来たら中央').toHaveText('');
  await check(getKeep(p), '案が来たら中央').toBeDisabled();
  await takeShot(p, 'm2');

  const m = await getMe(p);
  const t = await getTag(p, 0);
  await p.mouse.move(...m);
  await p.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await p.mouse.move(m[0] + ((t[0] - m[0]) * 0.6 * i) / 12, m[1] + ((t[1] - m[1]) * 0.6 * i) / 12);
    await wait(p, 40);
  }
  await wait(p, 200);
  await check(getLine(p), '途中は toward').toHaveText(/toward 0\.\d+ \(/);
  await check(getCode(p), '文字は同じ').toHaveValue(c0);
  await takeShot(p, 'm3');
  await p.mouse.up();
  await wait(p, 900);
  await check(p.locator('body'), '鳴り始める').toHaveClass(/(^| )on( |$)/);
  addNote('知らせ', await getMsg(p).textContent());

  await p.click('#to-score');
  await check(getKeep(p), '譜面でも Keep').toBeVisible();
  await wait(p, 500);
  await takeShot(p, 'm4');
  await getKeep(p).click();
  await check(getCode(p), '途中で Keep').toHaveValue(/toward/);
  await check(getCode(p), '途中で Keep').not.toHaveValue(c0);
  await check(p.locator('#pull'), '下書きが消える').toBeHidden();
  await lift(p, 'bass').click();
  await wait(p, 400);
  const before = getTags(p).filter({ hasText: '前の形' });
  await check(before, '前の形が残る').not.toHaveCount(0);
  await takeShot(p, 'm5');
  await before.click();
  await glide(p, '100');
  await getKeep(p).click();
  await check(getCode(p), '前の形で元通り').toHaveValue(c0);
  await p.keyboard.press('Control+z');
  await check(getCode(p), '磁石のまま取り消し').toHaveValue(/toward/);
  await check(p.locator('#pull'), '取り消した後は、引くまで下書きは出ない').toBeHidden();
  await wait(p, 300);
  await p.keyboard.press('Control+z');
  await check(getCode(p), 'もう一度取り消し').toHaveValue(c0);
  await wait(p, 300);

  await getTags(p).first().click();
  await glide(p, '100');
  await check(getLine(p), '100% は案そのもの').not.toHaveText(/toward/);
  await check(getCircle(p), '100% は案そのもの').toHaveText('100');
  await takeShot(p, 'm6');
  await p.keyboard.press('Escape');
  await glide(p, '');
  await check(getKeep(p), 'Esc で中央').toBeDisabled();
  await check(getCode(p), 'Esc で中央').toHaveValue(c0);
  await p.keyboard.press('Escape');
  await check(p.locator('#score'), 'もう一度で譜面').toBeVisible();
});

for (const lang of ['en', 'ja'] as const)
  test(`注文と同じ名前のトラックがあっても、焦点は押したボタンに残る(${lang})`, async ({ openMagnet }) => {
    const p = await openMagnet(1280, 860, 'dark', 'ok', lang);
    await getCode(p).fill('Bass: 0 3 | acid\nPart: x x | bd\n\n');
    await p.click('#apply');
    await enter(p);
    await p.click('#magnet .tabs .part');
    const chip = p.locator('#magnet [data-key="ask Bass"]');
    await chip.focus();
    await p.keyboard.press('Enter');
    await check(getSeek(p), '頼んでいる間').toHaveAttribute('aria-pressed', 'true');
    await check(chip).toBeFocused();
    await p.keyboard.press('Enter');
    await check(p.locator('#magnet .tabs [aria-pressed=true]'), 'トラックの画面に移らない').toHaveAttribute(
      'data-key',
      'part',
    );
  });
test('注釈から新しいパートを頼む', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'dark');
  await openExample(p, 'Last train');
  await wait(p, 200);
  await getCode(p).evaluate((c: HTMLTextAreaElement) => {
    const i = c.value.indexOf('\norgans');
    c.focus();
    c.setSelectionRange(i, i);
  });
  await p.keyboard.type('\n# a small bell answer');
  await p.keyboard.press('Control+i');
  await wait(p, 100);
  await waitDone(p);
  check((await getCalls(p))[0], '注釈の注文').toMatch(/asks for this: "a small bell answer"/);
  await check.poll(() => getTags(p).count(), '案が並ぶ').toBeGreaterThanOrEqual(3);
  await takeShot(p, 'm7');
  await p.keyboard.press('Tab');
  await getTags(p).first().click();
  await wait(p, 450);
  await takeShot(p, 'm8');
  await glide(p, '100');
  await getKeep(p).click();
  await check(getCode(p), '注釈の下に入る').toHaveValue(/# a small bell answer\n\w+:/);
  await check(p.locator('#magnet .tabs [aria-pressed=true]'), '新しいトラックが選ばれる').not.toHaveText('Track');
  await wait(p, 300);
  await takeShot(p, 'm9');
});

test('狭い画面で頼む', async ({ openMagnet }) => {
  const p = await openMagnet(390, 800, 'light');
  await takeShot(p, 'ma');
  await lift(p, 'bass').click();
  await getSide(p, 'up').click();
  await wait(p, 400);
  await getSeek(p).click();
  await waitDone(p);
  await check(getTags(p), '4つ').toHaveCount(4);
  await getTags(p).nth(1).click();
  await wait(p, 500);
  await checkFit(p);
  await takeShot(p, 'mb');
  await p.click('#to-score');
  await wait(p, 300);
  await takeShot(p, 'mc');
});

test('断られても磁石のまま。次に頼むと、つなぐ所へ案内する', async ({ openMagnet }) => {
  const p = await openMagnet(900, 800, 'light', 'deny');
  await lift(p, 'kick').click();
  await getSide(p, 'up').click();
  await wait(p, 400);
  await getSeek(p).click();
  await check(p.locator('#magnet'), '磁石のまま').toBeVisible();
  await check(getSeek(p), '待っていない').toHaveText('Takes');
  await getSeek(p).click();
  await check(p.locator('#ai form'), 'つなぐ所へ').toBeVisible();
});

test('使える量の上限なら知らせ、自動では繰り返さない', async ({ openMagnet }) => {
  const p = await openMagnet(900, 800, 'light', 'limit');
  await enter(p);
  await wait(p, 200);
  await getSide(p, 'up').click();
  await wait(p, 400);
  await getSeek(p).click();
  await check(getMsg(p), '上限の知らせ').toHaveText(/上限/);
  await wait(p, 300);
  check(await getCalls(p), '自動で繰り返さない').toHaveLength(1);
});

test('もう一度押すと止まる', async ({ openMagnet }) => {
  const p = await openMagnet(1024, 700, 'light');
  await enter(p);
  await wait(p, 200);
  await getSide(p, 'right').click();
  await wait(p, 400);
  await getSeek(p).click();
  await wait(p, 400);
  await getSeek(p).click();
  await check(getMsg(p), 'もう一度で止まる').toHaveText(/止め/);
  await takeShot(p, 'md');
});

// 案に近づくと、下書きが出て、知らせも長くなる。舞台と案の位置は変わらない
for (const reducedMotion of ['no-preference', 'reduce'] as const)
  test(`狭い画面でも、押した案に重なる(${reducedMotion})`, async ({ openMagnet }) => {
    const p = await openMagnet(390, 780, 'light');
    await p.emulateMedia({ reducedMotion });
    await enter(p);
    await p.click('#magnet .tabs .part');
    await p.locator('#magnet .chips button').nth(1).click();
    await waitDone(p);
    const getHeight = () => p.locator('#magnet .stage').evaluate(e => e.clientHeight);
    const before = await getHeight();
    await getTags(p).first().click();
    await wait(p, 1500);
    await check(p.locator('#pull'), '下書きが出る').toBeVisible();
    check(await getHeight(), '舞台の高さは変わらない').toBe(before);
    await check(getCircle(p), '案そのもの').toHaveText('100');
    await getCircle(p).focus();
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowLeft']) {
      await p.keyboard.press(key);
      await check(getCircle(p), `案の真ん中にいるので、${key} で少し動かしても離れない`).toHaveText('100');
    }
  });

test('待つ間につなぎ先を外すと、頼みも止まる', async ({ openMagnet }) => {
  const p = await openMagnet(1024, 700, 'light');
  await enter(p);
  await wait(p, 200);
  await getSide(p, 'right').click();
  await wait(p, 400);
  await getSeek(p).click();
  await check(getSeek(p)).toHaveText('Stop');
  await p.click('#more');
  await p.click('#ai > button');
  await p.click('#ai .off');
  await check(getMsg(p)).toHaveText('止めました');
  await check(getSeek(p)).toHaveText('Takes');
  await check(p.locator('#magnet'), '磁石のまま').toBeVisible();
  await wait(p, 2500);
  await check(getMsg(p), '後から答えが届かない').toHaveText('止めました');
});
