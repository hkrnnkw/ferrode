// 音声の準備に時間がかかるとき
import type { Page } from '@playwright/test';
import { apply, check, code, DUE, test, W } from './kit.ts';

/** 音声の準備を遅らせ、演奏の時計がいくつ動いているかを数える */
const slow = async (p: Page) => {
  await p.addInitScript(() => {
    window.AudioContext = class extends AudioContext {
      override async resume() {
        await new Promise(r => setTimeout(r, 800));
        await super.resume();
      }
    };
    const clocks = new Set<number>();
    const [set, clear] = [window.setInterval.bind(window), window.clearInterval.bind(window)];
    Object.assign(window, {
      clocks,
      setInterval: (f: () => void, ms: number) => {
        const id = set(f, ms);
        clocks.add(id);
        return id;
      },
      clearInterval: (id: number) => {
        clocks.delete(id);
        clear(id);
      },
    });
  });
};
const clocks = (p: Page) => p.evaluate(() => (window as unknown as { clocks: Set<number> }).clocks.size);

test('再生を押した後に打った文字は、Apply を待つ', async ({ open }) => {
  const p = await open(1280, 860, 'light', { before: slow });
  await p.click('#play');
  await p.focus('#code');
  await p.keyboard.press('Control+End');
  await p.keyboard.type('\nnew: x x | bd');
  await check(p.locator('#play')).toHaveAttribute('aria-label', /Stop|停止|止/);
  await check(p.locator('#lanes li[data-name="new"]'), 'まだ鳴らない').toHaveCount(0);
  await check(apply(p)).toHaveClass(DUE);
  await p.keyboard.press('Control+Enter');
  await check(p.locator('#lanes li[data-name="new"]')).toHaveCount(1);
});

test('準備の間に反映した曲は、そのまま鳴る', async ({ open }) => {
  const p = await open(1280, 860, 'light', { before: slow });
  await p.click('#play');
  await code(p).fill('solo: 0 | pluck');
  await p.keyboard.press('Control+Enter');
  await check.poll(() => clocks(p)).toBe(1);
  await W(p, 200);
  await check(p.locator('#lanes li[data-name]')).toHaveCount(1);
  await check(apply(p)).not.toHaveClass(DUE);
});

test('準備の間に何度押しても、演奏は一つだけ始まる', async ({ open }) => {
  const p = await open(1280, 860, 'light', { before: slow });
  for (let i = 0; i < 3; i++) await p.click('#play');
  await check.poll(() => clocks(p)).toBe(1);
  await W(p, 500);
  check(await clocks(p), '時計は一つ').toBe(1);
  await p.click('#play');
  await check.poll(() => clocks(p), '止まる').toBe(0);
});
