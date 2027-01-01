// 磁石の画面の検査に共通の道具。Claude の返事は replies/ の文字で代える
import { readFileSync } from 'node:fs';
import { open, W } from './kit.mjs';

const REPLIES = [1, 2].map(i => readFileSync(new URL(`./replies/a${i}.txt`, import.meta.url), 'utf8'));

/** 画面の中で動く。window.claude のまねをし、頼まれた文を window.calls に残す。mode は ok・deny(断る)・limit(上限) */
const pretend = ([A, mode, fine]) => {
  if (fine) {
    const g = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (k, o) {
      if (o) delete o.failIfMajorPerformanceCaveat;
      return g.call(this, k, o);
    };
  }
  window.calls = [];
  window.claude = {
    use: async k =>
      k === 'sample'
        ? async (q, o) => {
            window.calls.push(q);
            if (mode === 'deny') throw Object.assign(new Error('x'), { code: 'not_granted' });
            if (mode === 'limit') throw Object.assign(new Error('x'), { code: 'rate_limited' });
            const t = /Rewrite/.test(q) ? A[0] : A[1];
            let s = '';
            for (const l of t.split('\n')) {
              await new Promise((r, j) => {
                setTimeout(r, 250);
                o.signal.addEventListener('abort', () => j(Object.assign(new Error('c'), { code: 'cancelled' })));
              });
              s += l + '\n';
              o.onText({ text: s, delta: l });
            }
            return { text: t, truncated: false };
          }
        : { save: async () => {} },
  };
};

export const openMagnet = (width, height, colorScheme, mode = 'ok') =>
  open(width, height, colorScheme, { host: 'ferrode.test', init: [pretend, [REPLIES, mode, !!process.env.FINE]] });

export const line = p => p.textContent('#pull .line');
export const names = p => p.$$eval('#magnet .tag', l => l.length);
export const me = p =>
  p
    .locator('#magnet .me')
    .boundingBox()
    .then(r => [r.x + r.width / 2, r.y + r.height / 2]);
export const tag = (p, i) =>
  p.evaluate(i => {
    const t = document.querySelectorAll('#magnet .tag')[i];
    const s = document.querySelector('#magnet .stage').getBoundingClientRect();
    const r = t.getBoundingClientRect();
    const L = t.style.right !== '';
    return [L ? r.right + 10 + R() : r.left - 10 - R(), r.top + r.height / 2];
    function R() {
      return s.width < 700 ? 27 : Math.max(34, Math.min(50, s.height * 0.095));
    }
  }, i);
export const done = async p => {
  await p.waitForFunction(
    () => !document.querySelector('#magnet .seek[aria-pressed=true],#magnet .chips [aria-pressed=true]'),
    null,
    { timeout: 15000 },
  );
  await W(p, 400);
};
export const glide = async (p, v) => {
  await p.waitForFunction(v => document.querySelector('#magnet .me').textContent === v, v, { timeout: 8000 });
  await W(p, 150);
};
