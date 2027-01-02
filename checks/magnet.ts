// 磁石の画面の検査に共通の道具。AI の返事は replies/ の文字で代える
import { readFileSync } from 'node:fs';
import { type Page } from '@playwright/test';
import { type Scheme, test as base, wait } from './kit.ts';

declare global {
  interface Window {
    /** 頼まれた文 */
    calls: string[];
  }
}
const REPLIES = [1, 2].map(i => readFileSync(new URL(`./replies/a${i}.txt`, import.meta.url), 'utf8'));

/** ok、deny(断る)、limit(上限) */
type Mode = 'ok' | 'deny' | 'limit';
/** 画面の中で動く。つないだ後の状態から始め、AI の提供元のまねをし、頼まれた文を window.calls に残す */
const pretend = ([A, mode, fine]: [replies: string[], mode: Mode, fine: boolean]) => {
  if (fine) {
    const proto = HTMLCanvasElement.prototype as { getContext: (k: string, o?: WebGLContextAttributes) => unknown };
    const getOriginalContext = proto.getContext;
    proto.getContext = function (k, o) {
      if (o) delete o.failIfMajorPerformanceCaveat;
      return getOriginalContext.call(this, k, o);
    };
  }
  window.calls = [];
  const link = { service: 'openai', base: '', key: 'k', model: 'm', on: true };
  if (!localStorage.getItem('ferrode.ai')) localStorage.setItem('ferrode.ai', JSON.stringify(link));
  const fetchOriginal = window.fetch;
  window.fetch = async (url, o) => {
    if (!(url instanceof Request ? url.url : url.toString()).startsWith('https://api.openai.com/'))
      return fetchOriginal(url, o);
    if (!o?.body) return Response.json({ data: [] }); // モデルの一覧
    const q = (JSON.parse(o.body as string) as { messages: { content: string }[] }).messages[0].content;
    window.calls.push(q);
    if (mode === 'deny') return new Response('', { status: 401 });
    if (mode === 'limit') return new Response('', { status: 429 });
    const t = /Rewrite/.test(q) ? A[0] : A[1];
    const text = new TextEncoder();
    const say = (v: unknown) => text.encode(`data: ${JSON.stringify(v)}\n\n`);
    return new Response(
      new ReadableStream({
        async start(c) {
          o.signal?.addEventListener('abort', () => c.error(o.signal?.reason));
          for (const l of t.split('\n')) {
            await new Promise(r => setTimeout(r, 250));
            if (o.signal?.aborted) return;
            c.enqueue(say({ choices: [{ delta: { content: `${l}\n` }, finish_reason: null }] }));
          }
          c.enqueue(say({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
          c.close();
        },
      }),
    );
  };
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
        prepare: async p => {
          await p.addInitScript(pretend, [REPLIES, mode, !!process.env.FINE] as [string[], Mode, boolean]);
        },
      }),
    );
  },
});

/** いまの混ざり方の文 */
export const getLine = (p: Page) => p.locator('#pull .line');
export const getKeep = (p: Page) => p.locator('#acts .keep');
export const getTags = (p: Page) => p.locator('#magnet .tag');
export const getSide = (p: Page, to: 'left' | 'right' | 'up' | 'down') => p.locator(`#magnet .side.${to}`);
export const getSeek = (p: Page) => p.locator('#magnet .seek');
export const getCircle = (p: Page) => p.locator('#magnet .me');
export const getCalls = (p: Page) => p.evaluate(() => window.calls);
/** トラックの横の磁石。押すと、そのトラックの磁石が開く */
export const lift = (p: Page, track: string) => p.locator(`li[data-name="${track}"] .magnet`);
/** 初めのトラックの磁石を開く */
export const enter = (p: Page) => p.locator('#lanes .magnet').first().click();

type Point = [x: number, y: number];
/** 円の中心 */
export const getMe = async (p: Page): Promise<Point> => {
  const r = await getCircle(p).boundingBox();
  if (!r) throw new Error('円がない');
  return [r.x + r.width / 2, r.y + r.height / 2];
};
/** 案の磁石の中心 */
export const getTag = (p: Page, i: number): Promise<Point> =>
  getTags(p)
    .nth(i)
    .evaluate((t): Point => {
      const s = document.querySelector('#magnet .stage')!.getBoundingClientRect();
      const r = t.getBoundingClientRect();
      const R = Math.max(24, Math.min(s.width < 700 ? 29 : 58, s.height * 0.105));
      return [t.style.right !== '' ? r.right + 10 + R : r.left - 10 - R, r.top + r.height / 2];
    });
/** 案が出そろうまで待つ */
export const waitDone = async (p: Page) => {
  await p.waitForFunction(
    () => !document.querySelector('#magnet .seek[aria-pressed=true],#magnet .chips [aria-pressed=true]'),
    null,
    { timeout: 30_000 },
  );
  await wait(p, 400);
};
/** 円の中の数字が v になるまで待つ */
export const glide = async (p: Page, v: string) => {
  await p.waitForFunction(v => document.querySelector('#magnet .me')?.textContent === v, v, { timeout: 15_000 });
  await wait(p, 150);
};
