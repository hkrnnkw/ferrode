// 音声の準備に時間がかかるとき
import type { Page } from '@playwright/test';
import { getApply, check, getCode, DUE, getMsg, test, wait } from './kit.ts';

/** 音声の準備を、呼ばれるたびに順に waits ミリ秒ずつ遅らせ(最後の値は使い回す)、演奏の時計と音声の出口を数える */
const slowDown =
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
const delayOpening = slowDown(800);
const countClocks = (p: Page) => p.evaluate(() => (window as unknown as { clocks: Set<number> }).clocks.size);

test('再生を押した後に打った文字は、Apply を待つ', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare: delayOpening });
  await p.click('#play');
  await p.focus('#code');
  await p.keyboard.press('Control+End');
  await p.keyboard.type('\nnew: x x | bd');
  await check(p.locator('#play')).toHaveAttribute('aria-label', /Stop|停止|止/);
  await check(p.locator('#lanes li[data-name="new"]'), 'まだ鳴らない').toHaveCount(0);
  await check(getApply(p)).toHaveClass(DUE);
  await p.keyboard.press('Control+Enter');
  await check(p.locator('#lanes li[data-name="new"]')).toHaveCount(1);
});

test('準備の間に反映した曲は、そのまま鳴る', async ({ open }) => {
  const p = await open(1280, 860, 'light', { lang: 'ja', prepare: slowDown(3000) });
  await p.click('#play');
  await getCode(p).fill('solo: 0 | pluck');
  await p.click('#apply');
  check(await countClocks(p), 'まだ準備の間').toBe(0);
  await check.poll(() => countClocks(p)).toBe(1);
  await wait(p, 200);
  await check(p.locator('#lanes li[data-name]')).toHaveCount(1);
  await check(getApply(p)).not.toHaveClass(DUE);
});

test('準備の間に何度押しても、演奏は一つだけ始まる', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare: delayOpening });
  for (let i = 0; i < 3; i++) await p.click('#play');
  await check.poll(() => countClocks(p)).toBe(1);
  await wait(p, 500);
  check(await countClocks(p), '時計は一つ').toBe(1);
  await p.click('#play');
  await check.poll(() => countClocks(p), '止まる').toBe(0);
});

test('準備が終わらなくても、もう一度押せば鳴る', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare: slowDown(1e8, 0) });
  await p.click('#play');
  await wait(p, 300);
  check(await countClocks(p), 'まだ始まらない').toBe(0);
  await p.click('#play');
  await check.poll(() => countClocks(p)).toBe(1);
});

test('止めた後に、前の準備が終わっても鳴り出さない', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare: slowDown(2500, 0) });
  await p.click('#play');
  await wait(p, 200);
  await p.click('#play');
  await check.poll(() => countClocks(p)).toBe(1);
  await p.click('#play');
  await check.poll(() => countClocks(p)).toBe(0);
  await wait(p, 3000);
  check(await countClocks(p)).toBe(0);
});

test('音声の出口は、準備の間に何度押しても一つ', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare: slowDown(0) });
  for (let i = 0; i < 3; i++) await p.click('#play');
  await check.poll(() => countClocks(p)).toBe(1);
  const count = await p.evaluate(() => (window as unknown as { outputs: { count: number } }).outputs.count);
  check(count).toBe(1);
});

test('音声エンジンが止まったら知らせ、もう一度押せば新しく作って鳴らす', async ({ open }) => {
  const p = await open(1280, 860, 'light', {
    lang: 'en',
    prepare: async p => {
      await slowDown(0)(p);
      await p.addInitScript(() => {
        window.AudioWorkletNode = class extends AudioWorkletNode {
          constructor(...a: ConstructorParameters<typeof AudioWorkletNode>) {
            super(...a);
            Object.assign(window, { engine: this });
          }
        };
      });
    },
  });
  const count = () => p.evaluate(() => (window as unknown as { outputs: { count: number } }).outputs.count);
  await p.click('#play');
  await check.poll(() => countClocks(p)).toBe(1);
  // 壊れた設定を送り、エンジンの中で本当に例外を起こす。偽の processorerror は、届かないブラウザがある
  await p.evaluate(() =>
    (window as unknown as { engine: AudioWorkletNode }).engine.port.postMessage({ events: [{ at: 0, cfg: {} }] }),
  );
  await check(getMsg(p)).toHaveText(/internal error/);
  await check(p.locator('#play')).toHaveAttribute('aria-label', 'Play');
  check(await countClocks(p), '演奏の時計も止まる').toBe(0);
  await p.click('#play');
  await check.poll(() => countClocks(p), 'もう一度鳴る').toBe(1);
  check(await count(), '音声の出口を作り直す').toBe(2);
});

test('止まっている間は譜面を描き直さず、変わったときだけ描く', async ({ open }) => {
  const p = await open(1280, 860, 'light', {
    prepare: async p => {
      await p.addInitScript(() => {
        const drawn = { count: 0 };
        Object.assign(window, { drawn });
        const proto = CanvasRenderingContext2D.prototype;
        proto.clearRect = new Proxy(Reflect.get(proto, 'clearRect') as () => void, {
          apply: (f, self, args) => {
            drawn.count++;
            Reflect.apply(f, self, args);
          },
        });
      });
    },
  });
  /** f をしてから落ち着くまでに描いた回数 */
  const countDraws = async (f: () => Promise<unknown>) => {
    const count = () => p.evaluate(() => (window as unknown as { drawn: { count: number } }).drawn.count);
    await wait(p, 300);
    const was = await count();
    await f();
    await wait(p, 500);
    return (await count()) - was;
  };
  check(await countDraws(() => Promise.resolve()), '何もしなければ描かない').toBe(0);
  const acts: [string, () => Promise<unknown>][] = [
    ['消音', () => p.click('#lanes .mute')],
    ['ループ', () => p.click('#loop .again')],
    ['明暗', () => p.emulateMedia({ colorScheme: 'dark' })],
    ['窓の幅', () => p.setViewportSize({ width: 1000, height: 860 })],
    ['反映', async () => (await getCode(p).fill('solo: 0 | pluck\n\n'), p.click('#apply'))],
  ];
  for (const [name, f] of acts) check(await countDraws(f), name).toBeGreaterThan(0);
  check(await countDraws(() => p.click('#play')), '鳴っている間は描き続ける').toBeGreaterThan(5);
});
