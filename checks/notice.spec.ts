// 画面の下の知らせと、言葉の説明の札
import type { Page } from '@playwright/test';
import { apply, check, code, DUE, example, msg, shot, song, test, W } from './kit.ts';
import { enter } from './magnet.ts';

const height = (p: Page, of: string) => p.locator(of).evaluate(e => (e as HTMLElement).offsetHeight);
const foot = (p: Page) => height(p, 'footer');
const card = (p: Page) => p.locator('.card');

test('知らせは、ないときは場所を取らず、出てもコードを動かさず、読み終わる頃に消える', async ({ open }) => {
  const p = await open(1280, 800, 'light', { lang: 'ja' });
  check(await foot(p), '初めは何も出ない').toBe(0);
  const was = await height(p, '#editor');
  await p.click('#loop button');
  await check(msg(p)).not.toHaveText('');
  check(await foot(p), '出ている').toBeGreaterThan(20);
  check(await height(p, '#editor'), 'コードの欄は縮まない').toBe(was);
  await shot(p, 'notice');
  await p.mouse.move(600, 300);
  await check(msg(p), '消える').toHaveText('', { timeout: 9000 });
  check(await foot(p), '場所も空く').toBe(0);
});

test('誤りは、ほかの知らせが出て消えても、直すまで残る', async ({ open }) => {
  const p = await open(1280, 800, 'light', { lang: 'ja' });
  await code(p).fill('a: 0 | plucc');
  await p.keyboard.press('Control+Enter');
  await check(msg(p)).toHaveText(/plucc/);
  await p.click('#loop button');
  await check(p.locator('#msg .note')).not.toHaveText('');
  await check(msg(p), '並べて出す').toHaveText(/plucc/);
  await shot(p, 'both');
  await p.mouse.move(600, 300);
  await check(p.locator('#msg .note')).toHaveText('', { timeout: 9000 });
  await check(msg(p), '残る').toHaveText(/plucc/);
  await code(p).fill('a: 0 | pluck');
  await check(msg(p), '直すと消える').toHaveText('');
});

test('誤りが二つのファイルにあるとき、直した分だけが消える', async ({ open }) => {
  const main = 'import drums\na: 0 | plucc\nb: 0 | hit';
  const p = await open(1280, 800, 'light', {
    lang: 'ja',
    before: async p => {
      await p.addInitScript(
        kept => localStorage.setItem('ferrode.files', kept),
        JSON.stringify({ main, files: { drums: 'synth hit = sinn(freq)' } }),
      );
    },
  });
  await check(msg(p)).toHaveText(/plucc/);
  await check(msg(p)).toHaveText(/sinn/);
  await code(p).fill(main.replace('plucc', 'pluck'));
  await check(msg(p), '直した分は消える').not.toHaveText(/plucc/);
  await check(msg(p), 'ほかのファイルの分は残る').toHaveText(/sinn/);
  await code(p).fill('a: 0 | pluck');
  await check(msg(p), '取り込みをやめれば消える').toHaveText('');
});

test('磁石の円に焦点があっても、Ctrl+Enter は反映だけをする', async ({ open }) => {
  const p = await open(1280, 800, 'light', { lang: 'ja' });
  await enter(p);
  await code(p).fill('a: 0 | pluck');
  await check(apply(p)).toHaveClass(DUE);
  await p.focus('#magnet .me');
  await p.keyboard.press('Control+Enter');
  await check(apply(p)).not.toHaveClass(DUE);
  await check(msg(p), 'AI には頼まない').not.toHaveText(/AI/);
});

test('最後の行も、知らせに隠れない所まで送れる', async ({ open }) => {
  const p = await open(1280, 800, 'light', { lang: 'ja' });
  const wrong = [...'abcdef'].map(c => `${c}: 0 | plucc`).join('\n');
  await code(p).fill('# x\n'.repeat(60) + wrong);
  await p.keyboard.press('Control+Enter');
  await check(msg(p)).toHaveText(/plucc/);
  await p.locator('#editor').evaluate(e => (e.scrollTop = 0));
  await p.locator('#msg button').first().click();
  const gap = () =>
    p.evaluate(() => {
      const r = document.createRange();
      const t = document.querySelector('#paint')!.firstChild as Text;
      r.setStart(t, t.data.indexOf('plucc'));
      r.setEnd(t, t.data.indexOf('plucc') + 1);
      return document.querySelector('footer')!.getBoundingClientRect().top - r.getBoundingClientRect().bottom;
    });
  await check.poll(gap).toBeGreaterThan(0);
});

test('キーボードでは、Ctrl+K Ctrl+I でカーソルの言葉を説明する', async ({ open }) => {
  const p = await open(1280, 800, 'light', { lang: 'ja' });
  await code(p).fill('a: 0 | pluck');
  await W(p, 600);
  await check(card(p), '置いただけでは出ない').toBeHidden();
  await p.keyboard.press('Control+k');
  await p.keyboard.press('Control+i');
  await check(card(p)).toContainText('pluck');
  await shot(p, 'card');
  await check(p.locator('body'), '磁石は開かない').not.toHaveClass(/\bfield\b/);
  await p.keyboard.press('ArrowLeft');
  await check(card(p), 'カーソルを動かすと消える').toBeHidden();
  await p.keyboard.press('Control+k');
  await p.keyboard.type('x');
  await check(code(p), 'ほかのキーは、ふだんどおり').toHaveValue('a: 0 | plucxk');
});

test('Mac では、キーの案内を ⌘ と ⌥ で書く', async ({ open }) => {
  const p = await open(1280, 800, 'light', {
    lang: 'ja',
    before: async p => {
      await p.addInitScript(() =>
        Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }),
      );
    },
  });
  const play = p.locator('#play');
  await check(play).toHaveAttribute('title', '再生 / 停止(⌘+.)');
  await p.click('#more');
  await p.click('#lang [value=en]');
  await check(play, '英語でも').toHaveAttribute('title', 'Play / stop (⌘+.)');
  await p.click('#help');
  await check(p.locator('#ref')).toContainText('⌘+K ⌘+I');
  await check(p.locator('#ref')).toContainText('⌥+drag');
  await check(p.locator('#ref'), '候補だけは Ctrl').toContainText('Ctrl+Space');
  const hints = () =>
    p.evaluate(() =>
      [...document.querySelectorAll('[title], #ref')]
        .flatMap(e => [e.getAttribute('title') ?? '', e.id === 'ref' ? (e.textContent ?? '') : ''])
        .join('\n')
        .replaceAll('Ctrl+Space', ''),
    );
  await check.poll(hints, '古い書き方は残らない').not.toMatch(/Ctrl|Alt\+|on Mac/);
  await check.poll(hints, '置き換えは別のキー').toContain('(⌘+⌥+F)');
  await shot(p, 'mac');
  await p.click('#shut');
  await example(p, 'Night drive');
  await check(code(p), '曲例の注釈も').toHaveValue(/^# Night drive\. ⌘\+Enter/);
});

test('指で触る画面では、言葉に触れると説明が出る', async ({ browser, baseURL }) => {
  const c = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });
  const p = await c.newPage();
  await song(p);
  await p.goto(baseURL ?? '');
  await W(p, 700);
  const at = await p.evaluate(() => {
    const r = document.createRange();
    const t = document.querySelector('#paint')!.firstChild as Text;
    r.setStart(t, t.data.indexOf('scale'));
    r.setEnd(t, t.data.indexOf('scale') + 5);
    const q = r.getBoundingClientRect();
    return { x: q.x + q.width / 2, y: q.y + q.height / 2 };
  });
  await p.touchscreen.tap(at.x, at.y);
  await check(card(p)).toContainText('scale');
  await shot(p, 'tap');
  await p.touchscreen.tap(at.x, at.y);
  await p.evaluate(() => document.querySelector<HTMLElement>('#apply')!.focus());
  await W(p, 700);
  await check(card(p), 'すぐに欄を離れたら出ない').toBeHidden();
  await c.close();
});
