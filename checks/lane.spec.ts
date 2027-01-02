// トラックのメニュー。切り分け・複製・削除
import { type Opening, apply, check, code, deed, DUE, fits, shot, test, W } from './kit.ts';

const SONG = 'kick: x... x... | bd\nmel: 0 2 4 7 | duck kick\nr: in | hall\nscene a = kick mel\n';
const open = (main: string): Opening => ({
  lang: 'en',
  first: true,
  before: async p => {
    await p.addInitScript(s => {
      if (!localStorage.getItem('ferrode.files')) localStorage.setItem('ferrode.files', s);
    }, JSON.stringify({ main }));
  },
});

test('並びと、開け閉め', async ({ open: start }) => {
  const p = await start(1280, 900, 'light', open(SONG));
  const box = p.locator('#deeds');
  const more = (track: string) => p.locator(`li[data-name="${track}"] .more`);
  const row = p.locator('li[data-name="kick"] button');
  check(await row.evaluateAll(l => l.map(b => b.className)), 'ボタンの並び').toEqual([
    'mute',
    'solo',
    'magnet',
    'more',
  ]);
  await check(more('r'), 'バスには出さない').toHaveCount(0);
  await more('kick').click();
  await check(box.locator('button'), '中の並び').toHaveText(['Chop', 'Duplicate', 'Delete']);
  await check(more('kick')).toHaveAttribute('aria-expanded', 'true');
  const same = await box.locator('.delete').evaluate(b => {
    const probe = b.appendChild(document.createElement('i'));
    probe.style.color = 'var(--bad)';
    const want = getComputedStyle(probe).color;
    probe.remove();
    return getComputedStyle(b).color === want;
  });
  check(same, '削除は赤い').toBe(true);
  await shot(p, 'menu');
  await more('kick').click();
  await check(box, 'もう一度押すと閉じる').toBeHidden();
  await more('mel').click();
  await more('kick').click(); // 下の行は、開いたメニューに隠れる
  await check(box, 'ほかのトラックに移る').toBeVisible();
  await check(more('kick')).toHaveAttribute('aria-expanded', 'true');
  await check(more('mel')).toHaveAttribute('aria-expanded', 'false');
  await p.keyboard.press('ArrowDown');
  await check(box.locator('.duplicate')).toBeFocused();
  await p.keyboard.press('Escape');
  await check(box).toBeHidden();
  await check(more('kick'), 'Esc で元のボタンへ').toBeFocused();
});

test('複製と削除は、コードに書かれ、すぐ反映され、取り消せる', async ({ open: start }) => {
  const p = await start(1280, 900, 'dark', open(SONG));
  const rows = p.locator('#lanes li[data-name]');
  const names = () => rows.evaluateAll(l => l.map(x => (x as HTMLElement).dataset.name));
  await p.click('#play');
  await deed(p, 'kick', 'duplicate');
  await check(code(p)).toHaveValue(
    'kick: x... x... | bd\nkick2: x... x... | bd\nmel: 0 2 4 7 | duck kick\nr: in | hall\nscene a = kick kick2 mel\n',
  );
  check(await names()).toEqual(['kick', 'kick2', 'mel', 'r']);
  await W(p);
  await deed(p, 'kick', 'delete');
  await check(code(p)).toHaveValue('kick2: x... x... | bd\nmel: 0 2 4 7\nr: in | hall\nscene a = kick2 mel\n');
  check(await names()).toEqual(['kick2', 'mel', 'r']);
  await check(p.locator('li[data-name="kick2"] .more'), '隣のトラックへ').toBeFocused();
  await p.keyboard.press('Control+z');
  await p.keyboard.press('Control+z');
  await check(code(p), '取り消し').toHaveValue(SONG);
  check(await names()).toEqual(['kick', 'mel', 'r']);

  await test.step('切り分けの帯を開いたまま削除する', async () => {
    await deed(p, 'kick', 'chop');
    await check(p.locator('#slices')).toBeVisible();
    await deed(p, 'kick', 'delete');
    await check(p.locator('#slices')).toBeHidden();
  });
  await test.step('書きかけは待たせたまま', async () => {
    await p.focus('#code');
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText('mel2: 0');
    await p.keyboard.press('Escape');
    await deed(p, 'mel', 'duplicate');
    await check(code(p), '書きかけの名前も避ける').toHaveValue(/^mel3: 0 2 4 7$/m);
    await check(apply(p)).toHaveClass(DUE);
    check(await names()).toEqual(['mel', 'mel3', 'r']);
    await p.click('#apply');
    await check.poll(names).toEqual(['mel', 'mel3', 'r', 'mel2']);
  });
});

test('狭い画面でも収まり、最後の一つも消せる', async ({ open: start }) => {
  const p = await start(390, 800, 'dark', open('only: x | bd\n'));
  await p.click('li[data-name="only"] .more');
  await shot(p, 'narrow');
  await fits(p);
  await p.click('#deeds .delete');
  await check(code(p)).toHaveValue('');
  await check(p.locator('#lanes li[data-name]')).toHaveCount(0);
});
