// 文字盤が出て、見えている窓が下へずれたときの、上の段
import type { Page } from '@playwright/test';
import { check, DUE, getApply, getCode, loadSong, takeShot, test } from './kit.ts';

/** 文字盤が出たときのまねをする。ページの高さはそのままで、窓だけが縮んで by だけ下へずれる */
const slide = (p: Page, by: number, scale = 1) =>
  p.evaluate(
    ([by, scale]) => {
      const view = visualViewport!;
      const now = { pageTop: by, offsetTop: by, height: by ? innerHeight - 336 : innerHeight, scale };
      for (const [k, value] of Object.entries(now)) Object.defineProperty(view, k, { value, configurable: true });
      view.dispatchEvent(new Event('scroll'));
    },
    [by, scale],
  );
const measureTop = (p: Page) => p.locator('#head').evaluate(e => e.getBoundingClientRect().top);

for (const scheme of ['light', 'dark'] as const)
  test(`文字盤が出ても、上の段は見えている所に残る(${scheme})`, async ({ open }) => {
    const p = await open(390, 800, scheme);
    await getCode(p).focus();
    await p.keyboard.type('# ');
    await check(getApply(p)).toHaveClass(DUE);
    await slide(p, 300);
    check(await measureTop(p), '窓の上端に付いていく').toBe(300);
    await takeShot(p, 'adrift');
    await getApply(p).click(); // ほかのものに覆われていれば、押せずに落ちる
    await check(getApply(p), 'その場で反映できる').not.toHaveClass(DUE);

    const getShare = () => p.locator('#split').getAttribute('aria-valuenow');
    const was = await getShare();
    await p.locator('#split').focus();
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('ArrowUp');
    check(await getShare(), '段が下がっていても、境の割合は狂わない').toBe(was);

    await slide(p, 300, 2);
    check(await measureTop(p), '拡大している間は付いていかない').toBe(0);
    await slide(p, 0);
    check(await measureTop(p), '文字盤をしまえば元の所').toBe(0);
    await takeShot(p, 'back');
  });

test('文字盤が出ているときにメニューを開けば、文字盤をしまう', async ({ open }) => {
  const p = await open(390, 800, 'light');
  await getCode(p).focus();
  await slide(p, 300);
  await p.locator('#more').evaluate((e: HTMLElement) => e.click()); // iOS と同じく、押しても焦点は移らない
  await check(p.locator('#menu')).toBeVisible();
  await check(getCode(p)).not.toBeFocused();
});

test('指で触る画面では、どの入力欄も 16px 以上で、書き始めても拡大されない', async ({ browser, baseURL }) => {
  const c = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });
  const p = await c.newPage();
  await loadSong(p);
  await p.goto(baseURL ?? '');
  await p.click('#tabs .fold');
  await p.locator('#tree .bar .new').first().click();
  await check(p.locator('#tree input')).toBeVisible();
  const small = await p.evaluate(() =>
    [...document.querySelectorAll('textarea, input:not([type=range], [type=file])')]
      .map(e => [e.closest('[id]')?.id, parseFloat(getComputedStyle(e).fontSize)] as const)
      .filter(([, size]) => size < 16),
  );
  check(small).toEqual([]);
  check(await p.locator('#ai input').count(), 'AI の設定の欄も調べている').toBeGreaterThan(0);
  await c.close();
});
