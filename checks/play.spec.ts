// 音声の準備に時間がかかるとき
import type { Page } from '@playwright/test';
import { apply, check, code, DUE, msg, test, W } from './kit.ts';

/** 音声の準備を、呼ばれるたびに順に waits ミリ秒ずつ遅らせ(最後の値は使い回す)、演奏の時計と音声の出口を数える */
const slowly =
  (...waits: number[]) =>
  async (p: Page): Promise<void> => {
    await p.addInitScript(waits => {
      window.AudioContext = class extends AudioContext {
        constructor(o?: AudioContextOptions) {
          super(o);
          outputs.count++;
          const w = this.audioWorklet;
          w.addModule = async url => {
            await new Promise(r => setTimeout(r, 300));
            await AudioWorklet.prototype.addModule.call(w, url);
          };
        }
        override async resume() {
          const ms = (waits.length > 1 ? waits.shift() : waits[0]) ?? 0;
          await new Promise(r => setTimeout(r, ms));
          await super.resume();
        }
      };
      const outputs = { count: 0 };
      const clocks = new Set<number>();
      const [set, clear] = [window.setInterval.bind(window), window.clearInterval.bind(window)];
      Object.assign(window, {
        outputs,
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
    }, waits);
  };
const slow = slowly(800);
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
  const p = await open(1280, 860, 'light', { lang: 'ja', before: slowly(3000) });
  await p.click('#play');
  await code(p).fill('solo: 0 | pluck\n\n'); // 言葉の上で終わると、その説明が知らせを上書きする
  await p.click('#apply');
  check(await clocks(p), 'まだ準備の間').toBe(0);
  await check.poll(() => clocks(p)).toBe(1);
  await W(p, 200);
  await check(p.locator('#lanes li[data-name]')).toHaveCount(1);
  await check(apply(p)).not.toHaveClass(DUE);
  await check(msg(p), '鳴っているのに、再生を勧めない').not.toHaveText(/再生すると/);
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

test('準備が終わらなくても、もう一度押せば鳴る', async ({ open }) => {
  const p = await open(1280, 860, 'light', { before: slowly(1e8, 0) });
  await p.click('#play');
  await W(p, 300);
  check(await clocks(p), 'まだ始まらない').toBe(0);
  await p.click('#play');
  await check.poll(() => clocks(p)).toBe(1);
});

test('止めた後に、前の準備が終わっても鳴り出さない', async ({ open }) => {
  const p = await open(1280, 860, 'light', { before: slowly(2500, 0) });
  await p.click('#play');
  await W(p, 200);
  await p.click('#play');
  await check.poll(() => clocks(p)).toBe(1);
  await p.click('#play');
  await check.poll(() => clocks(p)).toBe(0);
  await W(p, 3000);
  check(await clocks(p)).toBe(0);
});

test('音声の出口は、準備の間に何度押しても一つ', async ({ open }) => {
  const p = await open(1280, 860, 'light', { before: slowly(0) });
  for (let i = 0; i < 3; i++) await p.click('#play');
  await check.poll(() => clocks(p)).toBe(1);
  const count = await p.evaluate(() => (window as unknown as { outputs: { count: number } }).outputs.count);
  check(count).toBe(1);
});
