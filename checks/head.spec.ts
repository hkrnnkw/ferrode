// 文字盤が出て、見えている窓が下へずれたときの、上の段
import type { Page } from '@playwright/test';
import { apply, check, code, DUE, shot, test } from './kit.ts';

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
const top = (p: Page) => p.locator('#head').evaluate(e => e.getBoundingClientRect().top);

for (const scheme of ['light', 'dark'] as const)
  test(`文字盤が出ても、上の段は見えている所に残る(${scheme})`, async ({ open }) => {
    const p = await open(390, 800, scheme);
    await code(p).focus();
    await p.keyboard.type('# ');
    await check(apply(p)).toHaveClass(DUE);
    await slide(p, 300);
    check(await top(p), '窓の上端に付いていく').toBe(300);
    await shot(p, 'adrift');
    await apply(p).click(); // ほかのものに覆われていれば、押せずに落ちる
    await check(apply(p), 'その場で反映できる').not.toHaveClass(DUE);

    const size = () => p.locator('#split').getAttribute('aria-valuenow');
    const was = await size();
    await p.locator('#split').focus();
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('ArrowUp');
    check(await size(), '段が下がっていても、境の割合は狂わない').toBe(was);

    await slide(p, 300, 2);
    check(await top(p), '拡大している間は付いていかない').toBe(0);
    await slide(p, 0);
    check(await top(p), '文字盤をしまえば元の所').toBe(0);
    await shot(p, 'back');
  });

test('文字盤が出ているときにメニューを開けば、文字盤をしまう', async ({ open }) => {
  const p = await open(390, 800, 'light');
  await code(p).focus();
  await slide(p, 300);
  await p.click('#more');
  await check(p.locator('#menu')).toBeVisible();
  await check(code(p)).not.toBeFocused();
});
