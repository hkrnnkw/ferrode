// 磁石の画面: 頼む・引く・残す・戻す、新しいパート、狭い画面、頼めないとき
import { check, code, example, fits, msg, note, shot, W } from './kit.ts';
import { calls, circle, done, glide, keep, line, me, seek, side, spark, tag, tags, test } from './magnet.ts';

test('頼む・引く・残す・戻す', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  const c0 = await code(p).inputValue();
  await check(p.locator('#to-magnet'), '切り替えが見える').toBeVisible();
  await spark(p, 'bass').click();
  await W(p, 300);
  await check(p.locator('#magnet .stage'), '磁石が開く').toBeVisible();
  await check(p.locator('#score'), '磁石が開く').toBeHidden();
  await check(code(p), 'コードは出たまま').toBeVisible();
  await check(p.locator('#pull'), '寄せるまで下書きは出ない').toBeHidden();
  check(await calls(p), '開くだけでは頼まない').toHaveLength(0);
  await shot(p, 'm0');
  await side(p, 'left').click();
  await W(p, 400);
  await seek(p).click();
  await W(p, 150);
  await shot(p, 'm1');
  await done(p);
  await check(tags(p), '4つ').toHaveCount(4);
  const asked = await calls(p);
  check(asked, '一度だけ').toHaveLength(1);
  check(asked[0], '向きが頼みになる').toMatch(/darker/);
  await check(circle(p), '案が来たら中央').toHaveText('');
  await check(keep(p), '案が来たら中央').toBeDisabled();
  await shot(p, 'm2');

  const m = await me(p);
  const t = await tag(p, 0);
  await p.mouse.move(...m);
  await p.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await p.mouse.move(m[0] + ((t[0] - m[0]) * 0.6 * i) / 12, m[1] + ((t[1] - m[1]) * 0.6 * i) / 12);
    await W(p, 40);
  }
  await W(p, 200);
  await check(line(p), '途中は toward').toHaveText(/toward 0\.\d+ \(/);
  await check(code(p), '文字は同じ').toHaveValue(c0);
  await shot(p, 'm3');
  await p.mouse.up();
  await W(p, 900);
  await check(p.locator('body'), '鳴り始める').toHaveClass(/(^| )on( |$)/);
  note('知らせ', await msg(p).textContent());

  await p.click('#to-score');
  await check(keep(p), '譜面でも Keep').toBeVisible();
  await W(p, 500);
  await shot(p, 'm4');
  await keep(p).click();
  await check(code(p), '途中で Keep').toHaveValue(/toward/);
  await check(code(p), '途中で Keep').not.toHaveValue(c0);
  await check(p.locator('#pull'), '下書きが消える').toBeHidden();
  await p.click('#to-magnet');
  await W(p, 400);
  const before = tags(p).filter({ hasText: '前の形' });
  await check(before, '前の形が残る').not.toHaveCount(0);
  await shot(p, 'm5');
  await before.click();
  await glide(p, '100');
  await keep(p).click();
  await check(code(p), '前の形で元通り').toHaveValue(c0);
  await p.keyboard.press('Control+z');
  await check(code(p), '磁石のまま取り消し').toHaveValue(/toward/);
  await check(p.locator('#pull'), '取り消した後は、引くまで下書きは出ない').toBeHidden();
  await W(p, 300);
  await p.keyboard.press('Control+z');
  await check(code(p), 'もう一度取り消し').toHaveValue(c0);
  await W(p, 300);

  await tags(p).first().click();
  await glide(p, '100');
  await check(line(p), '100% は案そのもの').not.toHaveText(/toward/);
  await check(circle(p), '100% は案そのもの').toHaveText('100');
  await shot(p, 'm6');
  await p.keyboard.press('Escape');
  await glide(p, '');
  await check(keep(p), 'Esc で中央').toBeDisabled();
  await check(code(p), 'Esc で中央').toHaveValue(c0);
  await p.keyboard.press('Escape');
  await check(p.locator('#score'), 'もう一度で譜面').toBeVisible();
});

for (const lang of ['en', 'ja'] as const)
  test(`注文と同じ名前のトラックがあっても、焦点は押したボタンに残る(${lang})`, async ({ openMagnet }) => {
    const p = await openMagnet(1280, 860, 'dark', 'ok', lang);
    await code(p).fill('Bass: 0 3 | acid\nPart: x x | bd\n\n');
    await p.click('#apply');
    await p.locator('#lanes .out .spark').click();
    const chip = p.locator('#magnet [data-key="ask Bass"]');
    await chip.focus();
    await p.keyboard.press('Enter');
    await check(seek(p), '頼んでいる間').toHaveAttribute('aria-pressed', 'true');
    await check(chip).toBeFocused();
    await p.keyboard.press('Enter');
    await check(p.locator('#magnet .tabs [aria-pressed=true]'), 'トラックの画面に移らない').toHaveAttribute(
      'data-key',
      'part',
    );
  });
test('注釈から新しいパートを頼む', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'dark');
  await example(p, 'Last train');
  await W(p, 200);
  await code(p).evaluate((c: HTMLTextAreaElement) => {
    const i = c.value.indexOf('\norgans');
    c.focus();
    c.setSelectionRange(i, i);
  });
  await p.keyboard.type('\n# a small bell answer');
  await p.keyboard.press('Control+i');
  await W(p, 100);
  await done(p);
  check((await calls(p))[0], '注釈の注文').toMatch(/asks for this: "a small bell answer"/);
  await check.poll(() => tags(p).count(), '案が並ぶ').toBeGreaterThanOrEqual(3);
  await shot(p, 'm7');
  await p.keyboard.press('Tab');
  await tags(p).first().click();
  await W(p, 450);
  await shot(p, 'm8');
  await glide(p, '100');
  await keep(p).click();
  await check(code(p), '注釈の下に入る').toHaveValue(/# a small bell answer\n\w+:/);
  await check(p.locator('#magnet .tabs [aria-pressed=true]'), '新しいトラックが選ばれる').not.toHaveText('Part');
  await W(p, 300);
  await shot(p, 'm9');
});

test('狭い画面で頼む', async ({ openMagnet }) => {
  const p = await openMagnet(390, 800, 'light');
  await shot(p, 'ma');
  await spark(p, 'bass').click();
  await side(p, 'up').click();
  await W(p, 400);
  await seek(p).click();
  await done(p);
  await check(tags(p), '4つ').toHaveCount(4);
  await tags(p).nth(1).click();
  await W(p, 500);
  await fits(p);
  await shot(p, 'mb');
  await p.click('#to-score');
  await W(p, 300);
  await shot(p, 'mc');
});

test('断られても磁石のまま。次に頼むと、つなぐ所へ案内する', async ({ openMagnet }) => {
  const p = await openMagnet(900, 800, 'light', 'deny');
  await spark(p, 'kick').click();
  await side(p, 'up').click();
  await W(p, 400);
  await seek(p).click();
  await check(p.locator('#magnet'), '磁石のまま').toBeVisible();
  await check(seek(p), '待っていない').toHaveText('Takes');
  await seek(p).click();
  await check(p.locator('#ai form'), 'つなぐ所へ').toBeVisible();
});

test('使える量の上限なら知らせ、自動では繰り返さない', async ({ openMagnet }) => {
  const p = await openMagnet(900, 800, 'light', 'limit');
  await p.click('#to-magnet');
  await W(p, 200);
  await side(p, 'up').click();
  await W(p, 400);
  await seek(p).click();
  await check(msg(p), '上限の知らせ').toHaveText(/上限/);
  await W(p, 300);
  check(await calls(p), '自動で繰り返さない').toHaveLength(1);
});

test('もう一度押すと止まる', async ({ openMagnet }) => {
  const p = await openMagnet(1024, 700, 'light');
  await p.click('#to-magnet');
  await W(p, 200);
  await side(p, 'right').click();
  await W(p, 400);
  await seek(p).click();
  await W(p, 400);
  await seek(p).click();
  await check(msg(p), 'もう一度で止まる').toHaveText(/止め/);
  await shot(p, 'md');
});

// 案に近づくと、下書きが出て、知らせも長くなる。舞台と案の位置は変わらない
for (const reducedMotion of ['no-preference', 'reduce'] as const)
  test(`狭い画面でも、押した案に重なる(${reducedMotion})`, async ({ openMagnet }) => {
    const p = await openMagnet(390, 780, 'light');
    await p.emulateMedia({ reducedMotion });
    await p.click('#to-magnet');
    await p.click('#magnet .tabs .part');
    await p.locator('#magnet .chips button').nth(1).click();
    await done(p);
    const height = () => p.locator('#magnet .stage').evaluate(e => e.clientHeight);
    const before = await height();
    await tags(p).first().click();
    await W(p, 1500);
    await check(p.locator('#pull'), '下書きが出る').toBeVisible();
    check(await height(), '舞台の高さは変わらない').toBe(before);
    await check(circle(p), '案そのもの').toHaveText('100');
    await circle(p).focus();
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowLeft']) {
      await p.keyboard.press(key);
      await check(circle(p), `案の真ん中にいるので、${key} で少し動かしても離れない`).toHaveText('100');
    }
  });

test('待つ間につなぎ先を外すと、頼みも止まる', async ({ openMagnet }) => {
  const p = await openMagnet(1024, 700, 'light');
  await p.click('#to-magnet');
  await W(p, 200);
  await side(p, 'right').click();
  await W(p, 400);
  await seek(p).click();
  await check(seek(p)).toHaveText('Stop');
  await p.click('#more');
  await p.click('#ai > button');
  await p.click('#ai .off');
  await check(msg(p)).toHaveText('止めました');
  await check(seek(p)).toHaveText('Takes');
  await check(p.locator('#magnet'), '磁石のまま').toBeVisible();
  await W(p, 2500);
  await check(msg(p), '後から答えが届かない').toHaveText('止めました');
});
