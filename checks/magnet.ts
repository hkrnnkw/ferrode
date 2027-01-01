// 磁石の画面の検査に共通の道具。Claude の返事は replies/ の文字で代える
import { readFileSync } from 'node:fs';
import { type Page } from '@playwright/test';
import { type Scheme, test as base, W } from './kit.ts';

declare global {
  interface Window {
    /** 頼まれた文 */
    calls: string[];
  }
}
const REPLIES = [1, 2].map(i => readFileSync(new URL(`./replies/a${i}.txt`, import.meta.url), 'utf8'));

/** ok、deny(断る)、limit(上限) */
type Mode = 'ok' | 'deny' | 'limit';
/** 画面の中で動く。window.claude のまねをし、頼まれた文を window.calls に残す */
const pretend = ([A, mode, fine]: [replies: string[], mode: Mode, fine: boolean]) => {
  if (fine) {
    const proto = HTMLCanvasElement.prototype as { getContext: (k: string, o?: WebGLContextAttributes) => unknown };
    const g = proto.getContext;
    proto.getContext = function (k, o) {
      if (o) delete o.failIfMajorPerformanceCaveat;
      return g.call(this, k, o);
    };
  }
  window.calls = [];
  const sample = async (
    q: string,
    o: { signal: AbortSignal; onText: (t: { text: string; delta: string }) => void },
  ) => {
    window.calls.push(q);
    if (mode === 'deny') throw Object.assign(new Error('x'), { code: 'not_granted' });
    if (mode === 'limit') throw Object.assign(new Error('x'), { code: 'rate_limited' });
    const t = /Rewrite/.test(q) ? A[0] : A[1];
    let s = '';
    for (const l of t.split('\n')) {
      await new Promise<void>((r, j) => {
        setTimeout(r, 250);
        o.signal.addEventListener('abort', () => j(Object.assign(new Error('c'), { code: 'cancelled' })));
      });
      s += l + '\n';
      o.onText({ text: s, delta: l });
    }
    return { text: t, truncated: false };
  };
  const use = async (k: string) => (k === 'sample' ? sample : { save: async () => {} });
  Object.assign(window, { claude: { use } });
};

type OpenMagnet = (
  width: number,
  height: number,
  colorScheme: Scheme,
  mode?: Mode,
  lang?: 'ja' | 'en',
) => Promise<Page>;
export const test = base.extend<{ openMagnet: OpenMagnet }>({
  openMagnet: async ({ open }, use) => {
    await use((width, height, colorScheme, mode = 'ok', lang) =>
      open(width, height, colorScheme, {
        host: 'ferrode.localhost',
        lang,
        before: async p => {
          await p.addInitScript(pretend, [REPLIES, mode, !!process.env.FINE] as [string[], Mode, boolean]);
        },
      }),
    );
  },
});

/** いまの混ざり方の文 */
export const line = (p: Page) => p.locator('#pull .line');
export const keep = (p: Page) => p.locator('#pull .keep');
export const tags = (p: Page) => p.locator('#magnet .tag');
export const side = (p: Page, to: 'left' | 'right' | 'up' | 'down') => p.locator(`#magnet .side.${to}`);
export const seek = (p: Page) => p.locator('#magnet .seek');
export const circle = (p: Page) => p.locator('#magnet .me');
export const calls = (p: Page) => p.evaluate(() => window.calls);
export const spark = (p: Page, track: string) => p.locator(`li[data-name="${track}"] .spark`);

type Point = [x: number, y: number];
/** 円の中心 */
export const me = async (p: Page): Promise<Point> => {
  const r = await circle(p).boundingBox();
  if (!r) throw new Error('円がない');
  return [r.x + r.width / 2, r.y + r.height / 2];
};
/** 案の磁石の中心 */
export const tag = (p: Page, i: number): Promise<Point> =>
  tags(p)
    .nth(i)
    .evaluate((t): Point => {
      const s = document.querySelector('#magnet .stage')!.getBoundingClientRect();
      const r = t.getBoundingClientRect();
      const R = s.width < 700 ? 27 : Math.max(34, Math.min(50, s.height * 0.095));
      return [t.style.right !== '' ? r.right + 10 + R : r.left - 10 - R, r.top + r.height / 2];
    });
/** 案が出そろうまで待つ */
export const done = async (p: Page) => {
  await p.waitForFunction(
    () => !document.querySelector('#magnet .seek[aria-pressed=true],#magnet .chips [aria-pressed=true]'),
    null,
    { timeout: 30_000 },
  );
  await W(p, 400);
};
/** 円の中の数字が v になるまで待つ */
export const glide = async (p: Page, v: string) => {
  await p.waitForFunction(v => document.querySelector('#magnet .me')?.textContent === v, v, { timeout: 15_000 });
  await W(p, 150);
};
