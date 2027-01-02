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
    await check(keep(p)).toBeInViewport();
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
    const rows = ((await line(p).textContent()) ?? '').split('\n').length;
    check((await box(p)).height, '一つの行は一段に収まる').toBeLessThan(rows * 31 + 1);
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
