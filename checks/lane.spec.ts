// トラックのメニュー。切り分け・複製・削除
import { type Opening, getApply, check, getCode, runDeed, DUE, checkFit, takeShot, test, wait } from './kit.ts';

const SONG = 'kick: x... x... | bd\nmel: 0 2 4 7 | duck kick\nr: in | hall\nscene a = kick mel\n';
const makeOpening = (main: string): Opening => ({
  lang: 'en',
  first: true,
  prepare: async p => {
    await p.addInitScript(s => {
      if (!localStorage.getItem('ferrode.files')) localStorage.setItem('ferrode.files', s);
    }, JSON.stringify({ main }));
  },
});

test('並びと、開け閉め', async ({ open: start }) => {
  const p = await start(1280, 900, 'light', makeOpening(SONG));
  const box = p.locator('#deeds');
  const getMore = (track: string) => p.locator(`li[data-name="${track}"] .more`);
  const row = p.locator('li[data-name="kick"] button');
  check(await row.evaluateAll(l => l.map(b => b.className)), 'ボタンの並び').toEqual([
    'mute',
    'solo',
    'magnet',
    'more',
  ]);
  await check(getMore('r'), 'バスには出さない').toHaveCount(0);
  await getMore('kick').click();
  await check(box.locator('button'), '中の並び').toHaveText(['Chop', 'Duplicate', 'Delete']);
  await check(getMore('kick')).toHaveAttribute('aria-expanded', 'true');
  const same = await box.locator('.delete').evaluate(b => {
    const probe = b.appendChild(document.createElement('i'));
    probe.style.color = 'var(--bad)';
    const want = getComputedStyle(probe).color;
    probe.remove();
    return getComputedStyle(b).color === want;
  });
  check(same, '削除は赤い').toBe(true);
  await takeShot(p, 'menu');
  await getMore('kick').click();
  await check(box, 'もう一度押すと閉じる').toBeHidden();
  await getMore('mel').click();
  await getMore('kick').click(); // 下の行は、開いたメニューに隠れる
  await check(box, 'ほかのトラックに移る').toBeVisible();
  await check(getMore('kick')).toHaveAttribute('aria-expanded', 'true');
  await check(getMore('mel')).toHaveAttribute('aria-expanded', 'false');
  await p.keyboard.press('ArrowDown');
  await check(box.locator('.duplicate')).toBeFocused();
  await p.keyboard.press('Escape');
  await check(box).toBeHidden();
  await check(getMore('kick'), 'Esc で元のボタンへ').toBeFocused();
});

test('複製と削除は、コードに書かれ、すぐ反映され、取り消せる', async ({ open: start }) => {
  const p = await start(1280, 900, 'dark', makeOpening(SONG));
  const rows = p.locator('#lanes li[data-name]');
  const listNames = () => rows.evaluateAll(l => l.map(x => (x as HTMLElement).dataset.name));
  await p.click('#play');
  await runDeed(p, 'kick', 'duplicate');
  await check(getCode(p)).toHaveValue(
    'kick: x... x... | bd\nkick2: x... x... | bd\nmel: 0 2 4 7 | duck kick\nr: in | hall\nscene a = kick kick2 mel\n',
  );
  check(await listNames()).toEqual(['kick', 'kick2', 'mel', 'r']);
  await wait(p);
  await runDeed(p, 'kick', 'delete');
  await check(getCode(p)).toHaveValue('kick2: x... x... | bd\nmel: 0 2 4 7\nr: in | hall\nscene a = kick2 mel\n');
  check(await listNames()).toEqual(['kick2', 'mel', 'r']);
  await check(p.locator('li[data-name="kick2"] .more'), '隣のトラックへ').toBeFocused();
  await p.keyboard.press('Control+z');
  await p.keyboard.press('Control+z');
  await check(getCode(p), '取り消し').toHaveValue(SONG);
  check(await listNames()).toEqual(['kick', 'mel', 'r']);

  await test.step('切り分けの帯を開いたまま削除する', async () => {
    await runDeed(p, 'kick', 'chop');
    await check(p.locator('#slices')).toBeVisible();
    await runDeed(p, 'kick', 'delete');
    await check(p.locator('#slices')).toBeHidden();
  });
  await test.step('書きかけは待たせたまま', async () => {
    await p.focus('#code');
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText('mel2: 0');
    await p.keyboard.press('Escape');
    await runDeed(p, 'mel', 'duplicate');
    await check(getCode(p), '書きかけの名前も避ける').toHaveValue(/^mel3: 0 2 4 7$/m);
    await check(getApply(p)).toHaveClass(DUE);
    check(await listNames()).toEqual(['mel', 'mel3', 'r']);
    await p.click('#apply');
    await check.poll(listNames).toEqual(['mel', 'mel3', 'r', 'mel2']);
  });
});

test('狭い画面でも収まり、最後の一つも消せる', async ({ open: start }) => {
  const p = await start(390, 800, 'dark', makeOpening('only: x | bd\n'));
  await p.click('li[data-name="only"] .more');
  await takeShot(p, 'narrow');
  await checkFit(p);
  await p.click('#deeds .delete');
  await check(getCode(p)).toHaveValue('');
  await check(p.locator('#lanes li[data-name]')).toHaveCount(0);
});
