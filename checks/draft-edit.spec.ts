// 下書きの書き直し: 曲にあるトラックの変奏と、書いている間の候補と説明
import { type Page } from '@playwright/test';
import { check, code, fits, shot, W } from './kit.ts';
import { circle, done, glide, keep, lift, line, seek, side, tags, test } from './magnet.ts';

const offers = (p: Page) => p.locator('#offers');
const card = (p: Page) => p.locator('.card');
const box = (p: Page) => p.locator('#pull');
/** 下書きの中の文字 s の真ん中 */
const word = (p: Page, s: string) =>
  line(p).evaluate((e, s) => {
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      const i = n.data.indexOf(s);
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + s.length);
      const b = r.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2, top: b.top, bottom: b.bottom };
    }
    throw new Error(`${s} がない`);
  }, s);

for (const [width, height, scheme] of [
  [1280, 860, 'dark'],
  [390, 800, 'light'],
] as const)
  test(`曲にあるトラックの下書きを書き直す(${width})`, async ({ openMagnet }) => {
    const p = await openMagnet(width, height, scheme);
    const was = await code(p).inputValue();
    await lift(p, 'bass').click();
    await side(p, 'right').click();
    await W(p, 600);
    await check(line(p), 'まだ変わる行だけ').toHaveText(/^\s*\| tilt 0\.\d+$/);
    await line(p).click();
    await check(line(p), '書く間は文の全体').toHaveText(/^bass: [^]*tilt 0\.\d+$/);
    await check(line(p).locator('mark').first(), '変わった所に色が残る').toHaveText(/tilt/);
    await p.keyboard.press('Control+End');
    await p.keyboard.type(' | gain 0.3', { delay: 20 });
    await W(p, 500);
    await check(line(p)).toBeFocused();
    await check(line(p)).toHaveText(/^bass: [^]*tilt 0\.\d+ \| gain 0\.3$/);
    await check(code(p), '曲のコードは変わらない').toHaveValue(was);
    await check(p.locator('#magnet .side[data-n]'), '引いた分も文に入り、円は中央に戻る').toHaveCount(0);
    await fits(p);
    await shot(p, 'e1');

    // 書いた文から、さらに引ける。戻すと書いた文、もう一度で曲の文
    await side(p, 'up').click();
    await W(p, 600);
    await check(line(p)).toHaveText(/gain 0\.3\s*\| density 0\.\d+$/);
    await circle(p).focus();
    await p.keyboard.press('Escape');
    await check(line(p), '書いた文に戻る').toHaveText(/gain 0\.3$/);
    await check(box(p)).toBeVisible();
    await circle(p).focus();
    await p.keyboard.press('Escape');
    await check(box(p), '曲の文に戻る').toBeHidden();
    await check(p.locator('#magnet')).toBeVisible();

    // 名前は変えられない
    await side(p, 'right').click();
    await W(p, 600);
    await line(p).click();
    await p.keyboard.press('Control+Home');
    await p.keyboard.type('x');
    await check(line(p)).toHaveClass(/bad/);
    await check(keep(p)).toBeDisabled();
    await p.keyboard.press('Backspace');
    await check(line(p)).not.toHaveClass(/bad/);
    await p.keyboard.press('Control+End');
    await p.keyboard.type(' | pan 0.1');
    await p.keyboard.press('Control+Enter');
    await check(code(p)).toHaveValue(/tilt 0\.\d+ \| pan 0\.1$/m);
  });

test('AI の変奏を選んで書き直す。元の文まで戻せば、何も変えていないのと同じ', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  const src = await code(p).inputValue();
  await lift(p, 'bass').click();
  await seek(p).click();
  await done(p);
  const many = await tags(p).count();
  await tags(p).first().click();
  await glide(p, '100');
  await line(p).click();
  await p.keyboard.press('Control+End');
  await p.keyboard.type(' | pan 0.2');
  await W(p, 500);
  await check(line(p)).toHaveText(/^bass: [^]* \| pan 0\.2$/);
  await check(tags(p), '元の案は周りに残る').toHaveCount(many);
  // 曲の文と同じにしても、書いている間はしまわない
  const own = /^bass: .*(?:\n {2}.*)*/m.exec(src)?.[0] ?? '';
  await p.keyboard.press('Control+a');
  await p.keyboard.insertText(own);
  await W(p, 500);
  await check(line(p)).toBeFocused();
  await check(box(p)).toBeVisible();
  await circle(p).focus();
  await check(box(p), '書き終えたらしまう').toBeHidden();
});

for (const [width, height, scheme] of [
  [1280, 860, 'light'],
  [390, 800, 'dark'],
] as const)
  test(`下書きの中でも、候補と説明が出る(${width})`, async ({ openMagnet }) => {
    const p = await openMagnet(width, height, scheme);
    const was = await code(p).inputValue();
    await p.locator('#lanes .out .part').click();
    await p.locator('#parts .role').nth(2).click();
    await p.locator('#parts .take').first().click({ timeout: 30_000 });
    await W(p, 400);

    // 書き始める前でも、重ねれば説明が出る
    const at = await word(p, 'echo');
    await p.mouse.move(at.x, at.y);
    await check(card(p)).toBeVisible();
    await check(card(p).locator('.what b')).toHaveText(/^echo/);
    const c = (await card(p).boundingBox())!;
    check(Math.min(Math.abs(c.y - at.bottom), Math.abs(c.y + c.height - at.top)), '言葉のすぐそば').toBeLessThan(14);
    await shot(p, 'e2');

    await line(p).click();
    await p.keyboard.press('Control+End');
    await p.keyboard.type(' | lp');
    await check(offers(p)).toBeVisible();
    await check(offers(p).locator('li').first()).toHaveText(/^lpf/);
    await shot(p, 'e3');
    await p.keyboard.press('Escape');
    await check(offers(p), 'Esc は、先に候補を閉じる').toBeHidden();
    await check(line(p)).toBeFocused();
    await p.keyboard.press('Control+Space');
    await check(offers(p)).toBeVisible();
    await p.keyboard.press('Tab');
    await check(offers(p)).toBeHidden();
    await check(line(p), '候補が入る').toHaveText(/\| lpf $/);
    await check(line(p)).toBeFocused();
    await p.keyboard.type('900');
    await W(p, 500);
    await check(line(p)).toHaveText(/\| lpf 900$/);
    await check(line(p)).not.toHaveClass(/bad/);
    await p.keyboard.type(' | nosuch');
    await p.keyboard.press('Control+k');
    await p.keyboard.press('Control+i');
    await check(card(p), '誤りの訳も出る').toContainText('nosuch');
    await p.keyboard.press('Control+z');
    await check(line(p)).not.toHaveText(/nosuch$/);
    await check(code(p), '曲のコードは変わらない').toHaveValue(was);

    // コードの欄へ移れば、そちらの言葉に出る
    await p.focus('#code');
    await code(p).evaluate((e: HTMLTextAreaElement) => {
      const at = e.value.indexOf('| acid') + 3;
      e.setSelectionRange(at, at);
    });
    await p.keyboard.press('Control+k');
    await p.keyboard.press('Control+i');
    await check(card(p)).toBeVisible();
    await check(card(p).locator('.what b')).toHaveText(/^acid/);
  });
