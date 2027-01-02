// 磁石の下書き: コードのその文の下に重ねる所、付いていく所、下端に出す所
import { type Page } from '@playwright/test';
import { check, code, fits, shot, W } from './kit.ts';
import { done, glide, keep, line, me, seek, side, tag, tags, test } from './magnet.ts';

const pick = (p: Page, name: string) => p.click(`#magnet .tabs [data-key="track ${name}"]`);
const box = (p: Page) => p.locator('#pull').evaluate(e => e.getBoundingClientRect().toJSON() as DOMRect);
/** コードの中の文字 s のある所 */
const textAt = (p: Page, s: string) =>
  p.locator('#paint').evaluate((e, s) => {
    const r = document.createRange();
    const node = e.firstChild as Text;
    const i = node.data.indexOf(s);
    r.setStart(node, i);
    r.setEnd(node, i + s.length);
    return r.getBoundingClientRect().toJSON() as DOMRect;
  }, s);
/** 下書きが s の行のすぐ下にある */
const under = async (p: Page, s: string, name: string) => {
  const [b, t] = [await box(p), await textAt(p, s)];
  check(b.top - t.bottom, name).toBeGreaterThanOrEqual(-1);
  check(b.top - t.bottom, name).toBeLessThan(12);
};

for (const [width, height, scheme] of [
  [1280, 800, 'light'],
  [1280, 800, 'dark'],
  [390, 800, 'light'],
] as const)
  test(`変わる行が、その文の下に出る(${width} ${scheme})`, async ({ openMagnet }) => {
    const p = await openMagnet(width, height, scheme);
    const was = await code(p).inputValue();
    await p.click('#to-magnet');
    await pick(p, 'bass');
    await side(p, 'up').click();
    await W(p, 600);
    await check(line(p), '足した行だけ').toHaveText(/^\s*\| density 0\.\d+$/);
    await under(p, 'gain 0.75', '文のすぐ下');
    const k = await keep(p).evaluate(e => e.getBoundingClientRect().toJSON() as DOMRect);
    check(Math.abs(k.top - (await box(p)).top), 'Keep は差分の最初の行').toBeLessThan(2);
    check(Math.abs(k.right - (await box(p)).right), 'Keep は右端').toBeLessThan(2);
    await shot(p, 'd1');
    await seek(p).click();
    await done(p);
    const [a, b] = [await me(p), await tag(p, 0)];
    await p.mouse.move(...a);
    await p.mouse.down();
    await p.mouse.move(a[0] + (b[0] - a[0]) * 0.55, a[1] + (b[1] - a[1]) * 0.55, { steps: 6 });
    await p.mouse.up();
    await W(p, 300);
    await check(line(p)).toHaveText(/toward/);
    const heights = await p.locator('#pull .clip').evaluateAll(l => l.map(e => (e as HTMLElement).offsetHeight));
    check(heights.length, 'toward の行').toBeGreaterThan(0);
    check(Math.max(...heights), 'toward の行は一段に収まる').toBeLessThan(32);
    await shot(p, 'd2');
    await tags(p).first().click();
    await glide(p, '100');
    await under(p, 'gain 0.75', '替わる文の下');
    await shot(p, 'd3');
    await fits(p);
    await p.keyboard.press('Escape');
    await check(p.locator('#pull')).toBeHidden();
    await check(keep(p)).toBeHidden();
    await check(code(p), '曲の文字は同じ').toHaveValue(was);
  });

test('書き足しても付いていき、書いている行は隠さない', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await code(p).fill('a: 0 3 | acid\nb: x x | bd\nc: x | hh\n');
  await p.keyboard.press('Control+Enter');
  await p.click('#to-magnet');
  await pick(p, 'a');
  await side(p, 'up').click();
  await W(p, 500);
  await p.focus('#code');
  await p.keyboard.press('Control+Home');
  await p.keyboard.type('# one\n\n');
  await under(p, 'a: 0 3 | acid', '上に書き足しても付いていく');
  await check(p.locator('#pull')).not.toHaveClass(/pinned/);
  await p.keyboard.press('ArrowDown');
  await check(p.locator('#pull'), '隠れる行に入ると、下端へ').toHaveClass(/pinned/);
  await shot(p, 'd4');
  await p.keyboard.press('ArrowDown');
  await check(p.locator('#pull'), '抜けると戻る').not.toHaveClass(/pinned/);
});

/** 書いている行の下の端が、下書きより上にある */
const clear = async (p: Page, name: string) => {
  const gap = () =>
    p.evaluate(() => {
      const c = document.querySelector<HTMLTextAreaElement>('#code')!;
      const r = document.createRange();
      r.setStart(document.querySelector('#paint')!.firstChild!, c.selectionEnd);
      r.collapse(true);
      return document.querySelector('#pull')!.getBoundingClientRect().top - r.getBoundingClientRect().bottom;
    });
  await check.poll(gap, name).toBeGreaterThanOrEqual(-1);
};
test('下端に出しても、書いている行は隠さない', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 800, 'light');
  const song = Array.from({ length: 14 }, (_, i) => `t${i}: x . x | bd`).join('\n');
  await code(p).fill(`${song}\n`);
  await p.keyboard.press('Control+Enter');
  await p.click('#to-magnet');
  await pick(p, 't8');
  await side(p, 'up').click();
  await W(p, 600);
  await p.focus('#code');
  await p.keyboard.press('Control+Home');
  for (let i = 0; i < 9; i++) await p.keyboard.press('ArrowDown');
  await p.keyboard.type(' ');
  await check(p.locator('#pull')).toHaveClass(/pinned/);
  await clear(p, 'main');
  await p.click('#more');
  await p.click('#examples button:has(b:text-is("Dub kit"))');
  await pick(p, 'chord');
  await side(p, 'left').click();
  await W(p, 500);
  await p.click('#tree li[data-path="dub/tones"]');
  await p.focus('#code');
  await p.keyboard.press('Control+Home');
  for (let i = 0; i < 12; i++) {
    await p.keyboard.press('ArrowDown');
    await clear(p, `ほかのファイル ${i}`);
  }
});

test('狭い画面: 伸びた下書きは終わりまで見え、早見表を開いても Keep を押せる', async ({ openMagnet }) => {
  const p = await openMagnet(390, 800, 'light');
  await p.click('#to-magnet');
  await pick(p, 'bass');
  await seek(p).click();
  await done(p);
  await tags(p).first().click();
  await glide(p, '100');
  const over = () =>
    p.evaluate(
      () =>
        document.querySelector('#pull')!.getBoundingClientRect().bottom -
        document.querySelector('#foot')!.getBoundingClientRect().top,
    );
  await check.poll(over, '知らせの裏に入らない').toBeLessThanOrEqual(1);
  await check(p.locator('#pull')).not.toHaveClass(/pinned/);
  await shot(p, 'd7');
  await p.click('#more');
  await p.click('#help');
  await shot(p, 'd8');
  await keep(p).click();
  await check(code(p)).toHaveValue(/xx\.xxx\.xxx\.xxX\.x/);
});

test('場面のある曲に足すパートは、場面にも加わると知らせる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 800, 'light', 'ok', 'en');
  await code(p).fill('a: 0 3 | acid\nb: x x | bd\n\nscene one = a b\nscene two = b\nsong one@4 two@4\n');
  await p.keyboard.press('Control+Enter');
  await p.click('#to-magnet');
  await p.click('#magnet .tabs .part');
  await p.locator('#magnet .chips button').nth(1).click();
  await done(p);
  await tags(p).first().click();
  await glide(p, '100');
  await check(p.locator('#msg')).toHaveText(/Keep also adds it to the scene "one"/);
  await keep(p).click();
  await check(code(p)).toHaveValue(/scene one = a b \w+\n/);
});

test('送って見えなくなれば下端に出て、そのまま Keep できる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 800, 'light');
  await p.click('#to-magnet');
  await pick(p, 'bass');
  await side(p, 'up').click();
  await W(p, 600);
  const scroll = (top: number) => p.locator('#editor').evaluate((e, top) => e.scrollTo(0, top), top);
  const at = await p.locator('#editor').evaluate(e => e.scrollTop);
  for (const top of [0, 9999]) {
    await scroll(top);
    await check(p.locator('#pull')).toHaveClass(/pinned/);
    await check(keep(p)).toBeInViewport({ ratio: 1 });
  }
  await keep(p).focus();
  await p.keyboard.press('Shift');
  await check(keep(p), '焦点は外れない').toBeFocused();
  await scroll(at);
  await check(p.locator('#pull'), '見えれば戻る').not.toHaveClass(/pinned/);
  await scroll(0);
  await keep(p).click();
  await check(code(p)).toHaveValue(/gain 0\.75\n {2}\| density 0\.\d+/);
  await check(p.locator('#pull')).toBeHidden();
});

test('ほかのファイルを開いている間は、下端に出す', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await p.click('#more');
  await p.click('#examples button:has(b:text-is("Dub kit"))');
  await p.click('#to-magnet');
  await pick(p, 'chord');
  await side(p, 'left').click();
  await W(p, 500);
  await p.click('#tree li[data-path="dub/tones"]');
  await check(p.locator('#pull')).toHaveClass(/pinned/);
  await check(line(p)).toBeInViewport();
  await shot(p, 'd5');
  await p.click('#tabs .tab[data-path="main"] .name');
  await check(p.locator('#pull'), 'main に戻れば文の下').not.toHaveClass(/pinned/);
});

test('新しいパートも、差し込む所に出す', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await p.click('#to-magnet');
  await p.click('#magnet .tabs .part');
  await p.locator('#magnet .chips button').nth(1).click();
  await done(p);
  await tags(p).first().click();
  await glide(p, '100');
  await check(line(p)).toHaveText(/^\w+: /);
  await check(line(p), '差し込む所が見える').toBeInViewport();
  await shot(p, 'd6');
});
