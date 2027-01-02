// 譜面のまま新しいパートを足す: 役割を選ぶ、聴き比べる、残す、やめる、磁石へ移る
import { type Page } from '@playwright/test';
import { check, code, fits, msg, shot, W } from './kit.ts';
import { calls, circle, keep, lift, line, test } from './magnet.ts';

const button = (p: Page) => p.locator('#lanes .out .part');
const role = (p: Page, name: string) => p.locator('#parts .role', { hasText: name });
const takes = (p: Page) => p.locator('#parts .take');
const trial = (p: Page) => p.locator('#lanes .trial');
/** 待つのをやめるボタンが、磁石へ移るボタンに替わるまで待つ */
const over = (p: Page) =>
  check(p.locator('#parts .end'), '答え終わる').toHaveAttribute('title', /混ぜる/, { timeout: 30_000 });

for (const [width, height, scheme] of [
  [1280, 860, 'dark'],
  [390, 800, 'light'],
] as const)
  test(`役割を選び、聴き比べて、残す(${width})`, async ({ openMagnet }) => {
    const p = await openMagnet(width, height, scheme);
    const was = await code(p).inputValue();
    await button(p).click();
    await check(p.locator('#score'), '譜面のまま').toBeVisible();
    await check(p.locator('#magnet')).toBeHidden();
    await check(button(p)).toHaveAttribute('aria-expanded', 'true');
    await check(role(p, 'Any'), '続けてキーで選べる').toBeFocused();
    check(await calls(p), '開くだけでは頼まない').toHaveLength(0);
    await fits(p);
    await shot(p, 'n1');
    await role(p, 'Bass').click();
    await check(p.locator('#parts .empty').first(), '案の場所を空けて待つ').toBeVisible();
    await shot(p, 'n2');
    await over(p);
    check((await calls(p))[0], '役割が頼みになる').toMatch(/Add a bass part/);
    check(await takes(p).count(), '案が並ぶ').toBeGreaterThanOrEqual(3);
    await check(msg(p)).toHaveText('案を押すと、曲に混ざって鳴ります');

    await takes(p).first().click();
    await check(takes(p).first()).toHaveAttribute('aria-pressed', 'true');
    await check(trial(p), '譜面に仮の行が出る').toBeInViewport();
    await check(p.locator('body'), '鳴り始める').toHaveClass(/(^| )on( |$)/);
    await check(line(p), 'コードに入る行が見える').toHaveText(/^\w+: /);
    await check(code(p), '文字は変わらない').toHaveValue(was);
    const first = await line(p).textContent();
    await W(p, 400);
    await fits(p);
    await shot(p, 'n3');
    await takes(p).nth(1).click();
    await check(line(p), '別の案に替わる').not.toHaveText(first ?? '');
    await check(trial(p)).toHaveCount(1);
    await takes(p).nth(1).click();
    await check(trial(p), 'もう一度押せば元の曲').toHaveCount(0);
    await check(p.locator('#pull')).toBeHidden();

    await takes(p).first().click();
    const name = (await trial(p).textContent()) ?? '';
    if (width > 560) await keep(p).click();
    else {
      await keep(p).focus();
      await p.keyboard.press('Enter');
    }
    await check(code(p), 'コードに入る').toHaveValue(new RegExp(`^${name}: `, 'm'));
    await check(p.locator('#parts'), '帯は閉じる').toBeHidden();
    await check(trial(p)).toHaveCount(0);
    await check(lift(p, name), '本物のトラックになり、続きを引ける').toBeFocused();
    await p.keyboard.press('Control+z');
    await check(code(p), '取り消せる').toHaveValue(was);
  });

test('Esc で元の音、もう一度で閉じる。開き直せば、案は残っている', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await button(p).click();
  await role(p, 'Melody').click();
  await over(p);
  const many = await takes(p).count();
  await takes(p).first().click();
  await check(trial(p)).toHaveCount(1);
  await p.keyboard.press('Escape');
  await check(trial(p), '元の音').toHaveCount(0);
  await check(takes(p), '帯は開いたまま').toHaveCount(many);
  await p.keyboard.press('Escape');
  await check(p.locator('#parts')).toBeHidden();
  await check(button(p)).toBeFocused();
  await button(p).click();
  await check(takes(p)).toHaveCount(many);
  await p.click('#parts .back');
  await check(role(p, 'Drums'), 'ほかの役割も頼める').toBeVisible();
  check(await calls(p), '頼み直してはいない').toHaveLength(1);
});

test('選んだ案のまま磁石へ移り、譜面へ戻れる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'dark');
  await button(p).click();
  await role(p, 'Texture').click();
  await over(p);
  const many = await takes(p).count();
  await takes(p).nth(1).click();
  const was = await line(p).textContent();
  await p.click('#parts .end');
  await check(p.locator('#magnet')).toBeVisible();
  await check(p.locator('#parts')).toBeHidden();
  await check(circle(p), '選んだ案に重なっている').toHaveText('100');
  await check(p.locator('#magnet .tag')).toHaveCount(many);
  await check(line(p)).toHaveText(was ?? '');
  await shot(p, 'n4');
  await p.click('#to-score');
  await check(p.locator('#score')).toBeVisible();
  await check(takes(p).nth(1)).toHaveAttribute('aria-pressed', 'true');
});

test('待つのをやめると、役割の一覧に戻る。トラックの磁石へ移れば閉じる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await button(p).click();
  await role(p, 'Any').click();
  await p.click('#parts .end');
  await check(msg(p)).toHaveText('止めました');
  await check(role(p, 'Any')).toBeVisible();
  await lift(p, 'bass').click();
  await p.click('#to-score');
  await check(p.locator('#parts')).toBeHidden();
  await check(button(p)).toHaveAttribute('aria-expanded', 'false');
});

test('頼めないと分かれば、帯を閉じて知らせる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light', 'deny');
  await button(p).click();
  await role(p, 'Bass').click();
  await check(p.locator('#parts')).toBeHidden();
  await check(msg(p)).not.toHaveText('');
});

test('何も書いていない曲でも、初めのパートを足せる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await code(p).fill('');
  await p.keyboard.press('Control+Enter');
  await check(p.locator('#lanes [data-name]')).toHaveCount(0);
  await button(p).click();
  await role(p, 'Melody').click();
  await over(p);
  await takes(p).first().click();
  await check(trial(p)).toBeInViewport();
  await keep(p).click();
  await check(code(p)).toHaveValue(/^\w+: /);
  await check(p.locator('#lanes [data-name]')).toHaveCount(1);
});
