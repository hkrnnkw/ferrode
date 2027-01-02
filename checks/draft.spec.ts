// 磁石の下書き: コードのその文の下に重ねる所、付いていく所、下端に出す所
import { type Page } from '@playwright/test';
import { check, getCode, checkFit, takeShot, wait } from './kit.ts';
import { waitDone, glide, getKeep, getLine, getMe, getSeek, getSide, getTag, getTags, test, enter } from './magnet.ts';

const pick = (p: Page, name: string) => p.click(`#magnet .tabs [data-key="track ${name}"]`);
const getBox = (p: Page) => p.locator('#pull').evaluate(e => e.getBoundingClientRect().toJSON() as DOMRect);
/** 下書きが s の行のすぐ下にある。滑り終えるとコードが送られるので、二つの場所は同じ瞬間に測る */
const checkUnder = async (p: Page, s: string, name: string) => {
  const gap = await p.evaluate(s => {
    const r = document.createRange();
    const node = document.querySelector('#paint')!.firstChild as Text;
    const i = node.data.indexOf(s);
    r.setStart(node, i);
    r.setEnd(node, i + s.length);
    return document.querySelector('#pull')!.getBoundingClientRect().top - r.getBoundingClientRect().bottom;
  }, s);
  check(gap, name).toBeGreaterThanOrEqual(-1);
  check(gap, name).toBeLessThan(12);
};

for (const [width, height, scheme] of [
  [1280, 800, 'light'],
  [1280, 800, 'dark'],
  [390, 800, 'light'],
] as const)
  test(`変わる行が、その文の下に出る(${width} ${scheme})`, async ({ openMagnet }) => {
    const p = await openMagnet(width, height, scheme);
    const was = await getCode(p).inputValue();
    await enter(p);
    await pick(p, 'bass');
    await getSide(p, 'up').click();
    await wait(p, 600);
    await check(getLine(p), '足した行だけ').toHaveText(/^\s*\| density 0\.\d+$/);
    await checkUnder(p, 'gain 0.75', '文のすぐ下');
    const k = await getKeep(p).evaluate(e => e.getBoundingClientRect().toJSON() as DOMRect);
    check(Math.abs(k.top - (await getBox(p)).top), 'Keep は差分の最初の行').toBeLessThan(2);
    check(Math.abs(k.right - (await getBox(p)).right), 'Keep は右端').toBeLessThan(2);
    await takeShot(p, 'd1');
    await getSeek(p).click();
    await waitDone(p);
    const [a, b] = [await getMe(p), await getTag(p, 0)];
    await p.mouse.move(...a);
    await p.mouse.down();
    await p.mouse.move(a[0] + (b[0] - a[0]) * 0.55, a[1] + (b[1] - a[1]) * 0.55, { steps: 6 });
    await p.mouse.up();
    await wait(p, 300);
    await check(getLine(p)).toHaveText(/toward/);
    const heights = await p.locator('#pull .clip').evaluateAll(l => l.map(e => (e as HTMLElement).offsetHeight));
    check(heights.length, 'toward の行').toBeGreaterThan(0);
    check(Math.max(...heights), 'toward の行は一段に収まる').toBeLessThan(32);
    await takeShot(p, 'd2');
    await getTags(p).first().click();
    await glide(p, '100');
    await checkUnder(p, 'gain 0.75', '替わる文の下');
    await takeShot(p, 'd3');
    await checkFit(p);
    await p.keyboard.press('Escape');
    await check(p.locator('#pull')).toBeHidden();
    await check(getKeep(p)).toBeHidden();
    await check(getCode(p), '曲の文字は同じ').toHaveValue(was);
  });

test('書き足しても付いていき、書いている行は隠さない', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getCode(p).fill('a: 0 3 | acid\nb: x x | bd\nc: x | hh\n');
  await p.keyboard.press('Control+Enter');
  await enter(p);
  await pick(p, 'a');
  await getSide(p, 'up').click();
  await wait(p, 500);
  await p.focus('#code');
  await p.keyboard.press('Control+Home');
  await p.keyboard.type('# one\n\n');
  await checkUnder(p, 'a: 0 3 | acid', '上に書き足しても付いていく');
  await check(p.locator('#pull')).not.toHaveClass(/pinned/);
  await p.keyboard.press('ArrowDown');
  await check(p.locator('#pull'), '隠れる行に入ると、下端へ').toHaveClass(/pinned/);
  await takeShot(p, 'd4');
  await p.keyboard.press('ArrowDown');
  await check(p.locator('#pull'), '抜けると戻る').not.toHaveClass(/pinned/);
});

/** 書いている行の下の端が、下書きより上にある */
const checkClear = async (p: Page, name: string) => {
  const measureGap = () =>
    p.evaluate(() => {
      const c = document.querySelector<HTMLTextAreaElement>('#code')!;
      const r = document.createRange();
      r.setStart(document.querySelector('#paint')!.firstChild!, c.selectionEnd);
      r.collapse(true);
      return document.querySelector('#pull')!.getBoundingClientRect().top - r.getBoundingClientRect().bottom;
    });
  await check.poll(measureGap, name).toBeGreaterThanOrEqual(-1);
};
test('下端に出しても、書いている行は隠さない', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 800, 'light');
  const song = Array.from({ length: 14 }, (_, i) => `t${i}: x . x | bd`).join('\n');
  await getCode(p).fill(`${song}\n`);
  await p.keyboard.press('Control+Enter');
  await enter(p);
  await pick(p, 't8');
  await getSide(p, 'up').click();
  await wait(p, 600);
  await p.focus('#code');
  await p.keyboard.press('Control+Home');
  for (let i = 0; i < 9; i++) await p.keyboard.press('ArrowDown');
  await p.keyboard.type(' ');
  await check(p.locator('#pull')).toHaveClass(/pinned/);
  await checkClear(p, 'main');
  await p.click('#more');
  await p.click('#examples button:has(b:text-is("Dub kit"))');
  await pick(p, 'chord');
  await getSide(p, 'left').click();
  await wait(p, 500);
  await p.click('#tree li[data-path="dub/tones"]');
  await p.focus('#code');
  await p.keyboard.press('Control+Home');
  for (let i = 0; i < 12; i++) {
    await p.keyboard.press('ArrowDown');
    await checkClear(p, `ほかのファイル ${i}`);
  }
});

test('狭い画面: 伸びた下書きは終わりまで見え、早見表を開いても Keep を押せる', async ({ openMagnet }) => {
  const p = await openMagnet(390, 800, 'light');
  await enter(p);
  await pick(p, 'bass');
  await getSeek(p).click();
  await waitDone(p);
  await getTags(p).first().click();
  await glide(p, '100');
  const measureOver = () =>
    p.evaluate(
      () =>
        document.querySelector('#pull')!.getBoundingClientRect().bottom -
        document.querySelector('#foot')!.getBoundingClientRect().top,
    );
  await check.poll(measureOver, '知らせの裏に入らない').toBeLessThanOrEqual(1);
  await check(p.locator('#pull')).not.toHaveClass(/pinned/);
  await takeShot(p, 'd7');
  await p.click('#more');
  await p.click('#help');
  await takeShot(p, 'd8');
  await getKeep(p).click();
  await check(getCode(p)).toHaveValue(/xx\.xxx\.xxx\.xxX\.x/);
});

test('場面のある曲に足すパートは、場面にも加わると知らせる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 800, 'light', 'ok', 'en');
  await getCode(p).fill('a: 0 3 | acid\nb: x x | bd\n\nscene one = a b\nscene two = b\nsong one@4 two@4\n');
  await p.keyboard.press('Control+Enter');
  await enter(p);
  await p.click('#magnet .tabs .part');
  await p.locator('#magnet .chips button').nth(1).click();
  await waitDone(p);
  await getTags(p).first().click();
  await glide(p, '100');
  await check(p.locator('#msg')).toHaveText(/Keep also adds it to the scene "one"/);
  await getKeep(p).click();
  await check(getCode(p)).toHaveValue(/scene one = a b \w+\n/);
});

test('送って見えなくなれば下端に出て、そのまま Keep できる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 800, 'light');
  await enter(p);
  await pick(p, 'bass');
  await getSide(p, 'up').click();
  await wait(p, 600);
  const scroll = (top: number) => p.locator('#editor').evaluate((e, top) => e.scrollTo(0, top), top);
  const at = await p.locator('#editor').evaluate(e => e.scrollTop);
  for (const top of [0, 9999]) {
    await scroll(top);
    await check(p.locator('#pull')).toHaveClass(/pinned/);
    await check(getKeep(p)).toBeInViewport({ ratio: 1 });
  }
  await getKeep(p).focus();
  await p.keyboard.press('Shift');
  await check(getKeep(p), '焦点は外れない').toBeFocused();
  await scroll(at);
  await check(p.locator('#pull'), '見えれば戻る').not.toHaveClass(/pinned/);
  await scroll(0);
  await getKeep(p).click();
  await check(getCode(p)).toHaveValue(/gain 0\.75\n {2}\| density 0\.\d+/);
  await check(p.locator('#pull')).toBeHidden();
});

test('ほかのファイルを開いている間は、下端に出す', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await p.click('#more');
  await p.click('#examples button:has(b:text-is("Dub kit"))');
  await enter(p);
  await pick(p, 'chord');
  await getSide(p, 'left').click();
  await wait(p, 500);
  await p.click('#tree li[data-path="dub/tones"]');
  await check(p.locator('#pull')).toHaveClass(/pinned/);
  await check(getLine(p)).toBeInViewport();
  await takeShot(p, 'd5');
  await p.click('#tabs .tab[data-path="main"] .name');
  await check(p.locator('#pull'), 'main に戻れば文の下').not.toHaveClass(/pinned/);
});

test('新しいパートも、差し込む所に出す', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await enter(p);
  await p.click('#magnet .tabs .part');
  await p.locator('#magnet .chips button').nth(1).click();
  await waitDone(p);
  await getTags(p).first().click();
  await glide(p, '100');
  await check(getLine(p)).toHaveText(/^\w+: /);
  await check(getLine(p), '差し込む所が見える').toBeInViewport();
  await takeShot(p, 'd6');
});
