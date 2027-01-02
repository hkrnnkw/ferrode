// 刻みの帯と、上のボタン、書き出し
import type { Page } from '@playwright/test';
import { apply, check, code, deed, DUE, msg, note, test, W } from './kit.ts';

/** 曲を書き換えて、すぐに反映する */
const set = async (p: Page, s: string) => {
  await p.focus('#code');
  await p.keyboard.press('Control+a');
  await p.keyboard.insertText(s);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+Shift+Enter');
  await W(p, 80);
};

test('断片を消す・入れ替える・写す・連打する', async ({ open }) => {
  const p = await open(1280, 900, 'light', { lang: 'en' });
  const slices = p.locator('#slices button');
  const band = p.locator('#slices');
  const more = (track: string) => p.locator(`[aria-label="Menu of ${track}"]`);
  const grid = (n: number) => p.locator(`.grid[value="${n}"]`);
  /** 空でない n 行目が w になる */
  const reads = (name: string, n: number, w: string) =>
    check.poll(async () => (await code(p).inputValue()).split('\n').filter(Boolean)[n], name).toBe(w);
  const box = async (i: number) => {
    const r = await slices.nth(i).boundingBox();
    if (!r) throw new Error(`断片 ${i} がない`);
    return r;
  };
  const at = async (i: number): Promise<[number, number]> => {
    const r = await box(i);
    return [r.x + r.width / 2, r.y + r.height * 0.6];
  };
  const drag = async (i: number, dx: number, dy: number, shift = false) => {
    const [x, y] = await at(i);
    if (shift) await p.keyboard.down('Shift');
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + dx / 2, y + dy / 2);
    await p.mouse.move(x + dx, y + dy);
    await p.mouse.up();
    if (shift) await p.keyboard.up('Shift');
    await W(p, 60);
  };
  const click = async (i: number) => {
    await p.mouse.click(...(await at(i)));
    await W(p, 60);
  };
  await set(
    p,
    'kick: x... x... | bd # four\nmel: 0 2 4 7\n  | pluck\n  | gain 0.5\nh: hh*8 | chop 8 <0 1> 1 2 3 4 5 6 7\nr: in | hall\nmel2: 0 | send r 0.3\n',
  );
  await p.click('#play');
  await deed(p, 'kick', 'chop');
  await reads('開くだけでは書かない', 0, 'kick: x... x... | bd # four');
  await click(4);
  await reads('消す', 0, 'kick: x... x... | bd | chop 8 0 1 2 3 . 5 6 7 # four');
  await click(4);
  await reads('戻すと chop が消える', 0, 'kick: x... x... | bd # four');
  const w = (await box(0)).width;
  await drag(0, w * 2, 0);
  await reads('横ドラッグで入れ替え', 0, 'kick: x... x... | bd | chop 8 2 1 0 3 4 5 6 7 # four');
  await drag(2, w * 3, 0, true);
  await reads('Shift で写す', 0, 'kick: x... x... | bd | chop 8 2 1 0 3 4 0 6 7 # four');
  await drag(5, 0, -33);
  await reads('上へドラッグで連打', 0, 'kick: x... x... | bd | chop 8 2 1 0 3 4 0*3 6 7 # four');
  await grid(16).click();
  await reads('16 に細かく', 0, 'kick: x... x... | bd | chop 16 4 5 2 3 0 1 6 7 8 9 0*3 1*3 12 13 14 15 # four');
  await grid(8).click();
  await reads('8 に戻す', 0, 'kick: x... x... | bd | chop 8 2 1 0 3 4 0*3 6 7 # four');
  await check(grid(8), '刻みの変更後も焦点が残る').toBeFocused();

  await test.step('キーで操作する', async () => {
    await slices.nth(1).focus();
    await p.keyboard.press('Enter');
    await reads('消す', 0, 'kick: x... x... | bd | chop 8 2 . 0 3 4 0*3 6 7 # four');
    await check(slices.nth(1), '焦点は断片のまま').toBeFocused();
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('ArrowUp');
    await reads('移って連打', 0, 'kick: x... x... | bd | chop 8 2 . 0*2 3 4 0*3 6 7 # four');
    await W(p, 60);
    await p.keyboard.press('Alt+ArrowRight');
    await reads('入れ替え', 0, 'kick: x... x... | bd | chop 8 2 . 3 0*2 4 0*3 6 7 # four');
    await W(p, 60);
  });
  await p.click('.clear');
  await reads('Reset', 0, 'kick: x... x... | bd # four');
  await W(p, 60);
  await p.focus('#code');
  await p.keyboard.press('Control+z');
  await reads('取り消し', 0, 'kick: x... x... | bd | chop 8 2 . 3 0*2 4 0*3 6 7 # four');

  await deed(p, 'mel', 'chop');
  await grid(16).click();
  await check(grid(16), '切り分ける前でも焦点が残る').toBeFocused();
  await W(p, 60);
  await grid(8).click();
  await click(1);
  const mel = async () => (await code(p).inputValue()).split('\n').slice(1, 5);
  await check
    .poll(mel, '複数行の末尾')
    .toEqual(['mel: 0 2 4 7', '  | pluck', '  | gain 0.5', '  | chop 8 0 . 2 3 4 5 6 7']);
  await click(1);
  await check
    .poll(mel, '複数行から外す')
    .toEqual(['mel: 0 2 4 7', '  | pluck', '  | gain 0.5', 'h: hh*8 | chop 8 <0 1> 1 2 3 4 5 6 7']);
  await deed(p, 'h', 'chop');
  await check(slices, '手書きは帯にしない').toHaveCount(0);
  note('手書きの知らせ', `${await msg(p).textContent()} / Reset 使える: ${await p.isEnabled('.clear')}`);
  await check(more('r'), 'バスには出さない').toHaveCount(0);
  await deed(p, 'h', 'chop');
  await check(band, '閉じる').toBeHidden();
  await deed(p, 'mel2', 'chop');
  await click(0);
  await reads('send の後ろでも効く', 6, 'mel2: 0 | send r 0.3 | chop 8 . 1 2 3 4 5 6 7');
  await p.keyboard.press('Escape');
  await check(more('mel2'), 'Esc で閉じて元のボタンへ').toBeFocused();
  await set(p, 'meter 7/8\nk: x.x.x.. | bd\n');
  await deed(p, 'k', 'chop');
  await check(p.locator('.grid'), '7/8 の刻み').toHaveText(['7', '14', '28']);
  await set(p, 'hi: x.\n');
  await check(band, 'トラックが消えたら閉じる').toBeHidden();
});

test('メニュー、早見表、Apply、WAV', async ({ open }) => {
  const p = await open(1280, 900, 'light', { lang: 'en' });
  await set(p, 'hi: x.\n');
  await p.click('#play');
  await p.click('#more');
  await check(p.locator('#menu'), 'メニューが開く').toBeVisible();
  await p.keyboard.press('Escape');
  await check(p.locator('#menu'), 'Esc でメニューが閉じる').toBeHidden();
  await p.click('#more');
  await p.click('#help');
  await check(p.locator('#ref'), '早見表が開く').toBeVisible();
  await p.click('#shut');
  await check(p.locator('#ref'), '早見表が閉じる').toBeHidden();
  await p.focus('#code');
  await p.keyboard.press('Control+End');
  await p.keyboard.type('b: 0');
  await check(apply(p), '変更で Apply が灯る').toHaveClass(DUE);
  await p.click('#apply');
  await check(apply(p), '反映で消える').not.toHaveClass(DUE);
  await p.click('#play');
  const download = p.waitForEvent('download', { timeout: 30_000 });
  await p.click('#more');
  await p.click('#wav');
  check((await download).suggestedFilename(), 'WAV').toBe('ferrode.wav');
});
