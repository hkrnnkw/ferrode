// 画面の検査に共通の道具
import { type Page, expect, test as base } from '@playwright/test';
import { EXAMPLES } from '../examples/index.ts';

export interface Opening {
  lang?: 'ja' | 'en';
  host?: string;
  /** 読み込む前の用意 */
  prepare?: (p: Page) => Promise<void>;
  /** 曲を置かず、初めて開いたときのままにする */
  first?: boolean;
}
export type Scheme = 'light' | 'dark';
type Open = (width: number, height: number, colorScheme: Scheme, o?: Opening) => Promise<Page>;

/** 外れても先へ進み、最後に不合格にする。画面についての検査は、合うまで待つ */
export const check = expect.configure({ soft: true });
/** 合否には関わらない手がかりを、結果に残す */
export const addNote = (type: string, description: string | null) =>
  test.info().annotations.push({ type, description: description ?? '' });

/** 何も保存していなければ、曲を一つ置いておく。保存した後に読み込み直しても、上書きしない */
export const loadSong = (p: Page) =>
  p.addInitScript(
    s => {
      if (['ferrode.files', 'ferrode.code'].some(k => localStorage.getItem(k) !== null)) return;
      try {
        localStorage.setItem('ferrode.files', s);
      } catch {
        /* 保存できないブラウザのまねをしている */
      }
    },
    JSON.stringify({ main: EXAMPLES[0].code }),
  );

export const test = base.extend<{ open: Open }>({
  /** 画面を 1 つ開く。中で起きた誤りは、どれも不合格に数える */
  open: async ({ browser, baseURL }, use) => {
    const errors: string[] = [];
    const pages: Page[] = [];
    await use(async (width, height, colorScheme, { lang, host, prepare, first } = {}) => {
      const c = await browser.newContext({ viewport: { width, height }, colorScheme });
      const p = await c.newPage();
      pages.push(p);
      p.on('pageerror', e => errors.push(e.stack ?? e.message));
      p.on('console', m => {
        // bin/headers.ts の見出しに止められたもの。手元と公開先で同じ見出しなので、公開した後も動かない
        if (/Content Security Policy/.test(m.text())) errors.push(m.text());
        if (['warning', 'error'].includes(m.type()) && !/GPU stall|fonts|ERR_/.test(m.text()))
          addNote('console', m.text().slice(0, 300));
      });
      if (lang)
        await p.addInitScript(l => {
          if (!localStorage.getItem('ferrode.lang')) localStorage.setItem('ferrode.lang', l);
        }, lang);
      await prepare?.(p);
      if (!first) await loadSong(p);
      const url = new URL(baseURL ?? '');
      if (host) url.hostname = host;
      await p.goto(url.href);
      await wait(p, 700);
      return p;
    });
    check(errors, '画面の中の誤り').toEqual([]);
    for (const p of pages) await p.context().close();
  },
});

export const getCode = (p: Page) => p.locator('#code');
export const getMsg = (p: Page) => p.locator('#msg');
export const getApply = (p: Page) => p.locator('#apply');
/** 反映を待っている印 */
export const DUE = /\bdue\b/;
/** 決まった時間だけ待つ。何も起きないことを確かめる前と、動きが落ち着くのを待つときに使う */
export const wait = (p: Page, ms = 120) => p.waitForTimeout(ms);
/** 見て確かめるための画像。test-results/ に残る */
export const takeShot = (p: Page, name: string) => p.screenshot({ path: test.info().outputPath(`${name}.png`) });
/** 横にはみ出していない */
export const checkFit = (p: Page) =>
  check.poll(() => p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'はみ出し').toBe(0);
/** 演奏しながら境の線を step ずつ 20 回動かし、譜面の絵が消えていたコマを返す */
export const countBlanks = (p: Page, step: number) =>
  p.locator('#split').evaluate(async (bar, step) => {
    const roll = document.querySelector<HTMLCanvasElement>('#roll')!;
    const y = bar.getBoundingClientRect().top + 1;
    const send = (type: string, dy: number) =>
      bar.dispatchEvent(new PointerEvent(type, { clientX: 400, clientY: y + dy, pointerId: 1, bubbles: true }));
    /** 小節番号の段に、何か描いてあるか */
    const isDrawn = () =>
      roll
        .getContext('2d')!
        .getImageData(0, 0, roll.width, 30)
        .data.some(v => v > 0);
    bar.setPointerCapture = () => {};
    send('pointerdown', 0);
    const out: number[] = [];
    for (let i = 1; i <= 20; i++) {
      send('pointermove', i * step);
      // 絵を描いて、画面に出した後
      await new Promise(r => requestAnimationFrame(() => setTimeout(r)));
      if (!isDrawn()) out.push(i);
    }
    send('pointerup', 20 * step);
    return out;
  }, step);
/** トラックのメニューから選ぶ */
export const runDeed = async (p: Page, track: string, what: 'chop' | 'duplicate' | 'delete') => {
  await p.click(`li[data-name="${track}"] .more`);
  await p.click(`#deeds .${what}`);
};
/** 題が name の曲例を開く。説明文は見ない */
export const openExample = async (p: Page, name: string) => {
  await p.click('#more');
  await p.click(`#examples button:has(b:text-is("${name}"))`);
};
/** 入力欄で選んでいる文字 */
export const getSelected = (p: Page) =>
  p.evaluate(() => {
    const i = document.activeElement as HTMLInputElement | HTMLTextAreaElement;
    return i.value.slice(i.selectionStart ?? 0, i.selectionEnd ?? 0);
  });
