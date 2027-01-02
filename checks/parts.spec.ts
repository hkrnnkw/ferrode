// 譜面のまま新しいパートを足す: 役割を選ぶ、聴き比べる、残す、やめる、磁石へ移る
import { type Page } from '@playwright/test';
import { check, code, fits, msg, shot, W } from './kit.ts';
import { calls, circle, keep, lift, line, seek, side, test } from './magnet.ts';

const button = (p: Page) => p.locator('#lanes .out .part');
const role = (p: Page, name: string) => p.locator('#parts .role', { hasText: name });
const takes = (p: Page) => p.locator('#parts .take');
const trial = (p: Page) => p.locator('#lanes .trial');
/** 待つのをやめるボタンが、磁石へ移るボタンに替わるまで待つ */
const over = (p: Page) =>
  check(p.locator('#parts .end'), '答え終わる').toHaveAttribute('title', /混ぜる/, { timeout: 30_000 });

for (const [width, height, scheme] of [
  [1280, 860, 'dark'],
  [390, 800, 'light'],
] as const)
  test(`役割を選び、聴き比べて、残す(${width})`, async ({ openMagnet }) => {
    const p = await openMagnet(width, height, scheme);
    const was = await code(p).inputValue();
    await button(p).click();
    await check(p.locator('#score'), '譜面のまま').toBeVisible();
    await check(p.locator('#magnet')).toBeHidden();
    await check(button(p)).toHaveAttribute('aria-expanded', 'true');
    await check(role(p, 'Any'), '続けてキーで選べる').toBeFocused();
    check(await calls(p), '開くだけでは頼まない').toHaveLength(0);
    await fits(p);
    await shot(p, 'n1');
    await role(p, 'Bass').click();
    await check(p.locator('#parts .empty').first(), '案の場所を空けて待つ').toBeVisible();
    await shot(p, 'n2');
    await over(p);
    check((await calls(p))[0], '役割が頼みになる').toMatch(/Add a bass part/);
    check(await takes(p).count(), '案が並ぶ').toBeGreaterThanOrEqual(3);
    await check(msg(p)).toHaveText('案を押すと、曲に混ざって鳴ります');

    await takes(p).first().click();
    await check(takes(p).first()).toHaveAttribute('aria-pressed', 'true');
    await check(trial(p), '譜面に仮の行が出る').toBeInViewport();
    await check(p.locator('body'), '鳴り始める').toHaveClass(/(^| )on( |$)/);
    await check(line(p), 'コードに入る行が見える').toHaveText(/^\w+: /);
    await check(code(p), '文字は変わらない').toHaveValue(was);
    const first = await line(p).textContent();
    await W(p, 400);
    await fits(p);
    await shot(p, 'n3');
    await takes(p).nth(1).click();
    await check(line(p), '別の案に替わる').not.toHaveText(first ?? '');
    await check(trial(p)).toHaveCount(1);
    await takes(p).nth(1).click();
    await check(trial(p), 'もう一度押せば元の曲').toHaveCount(0);
    await check(p.locator('#pull')).toBeHidden();

    await takes(p).first().click();
    const name = (await trial(p).textContent()) ?? '';
    if (width > 560) await keep(p).click();
    else {
      await keep(p).focus();
      await p.keyboard.press('Enter');
    }
    await check(code(p), 'コードに入る').toHaveValue(new RegExp(`^${name}: `, 'm'));
    await check(p.locator('#parts'), '帯は閉じる').toBeHidden();
    await check(trial(p)).toHaveCount(0);
    await check(lift(p, name), '本物のトラックになり、続きを引ける').toBeFocused();
    await p.keyboard.press('Control+z');
    await check(code(p), '取り消せる').toHaveValue(was);
  });

test('Esc で元の音、もう一度で閉じる。開き直せば、案は残っている', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await button(p).click();
  await role(p, 'Melody').click();
  await over(p);
  const many = await takes(p).count();
  await takes(p).first().click();
  await check(trial(p)).toHaveCount(1);
  await p.keyboard.press('Escape');
  await check(trial(p), '元の音').toHaveCount(0);
  await check(takes(p), '帯は開いたまま').toHaveCount(many);
  await p.keyboard.press('Escape');
  await check(p.locator('#parts')).toBeHidden();
  await check(button(p)).toBeFocused();
  await button(p).click();
  await check(takes(p)).toHaveCount(many);
  await p.click('#parts .back');
  await check(role(p, 'Drums'), 'ほかの役割も頼める').toBeVisible();
  check(await calls(p), '頼み直してはいない').toHaveLength(1);
});

for (const [width, height] of [
  [1280, 860],
  [390, 800],
])
  test(`選んだ案を磁石の中央に移し、四方向に引いて、残す(${width})`, async ({ openMagnet }) => {
    const p = await openMagnet(width, height, 'dark');
    const was = await code(p).inputValue();
    await button(p).click();
    await role(p, 'Texture').click();
    await over(p);
    const many = await takes(p).count();
    await takes(p).nth(1).click();
    const name = (await trial(p).textContent()) ?? '';
    const take = (await line(p).textContent()) ?? '';
    await p.click('#parts .end');
    await check(p.locator('#magnet')).toBeVisible();
    await check(p.locator('#parts')).toBeHidden();
    for (const to of ['left', 'right', 'up', 'down'] as const) await check(side(p, to), to).toBeVisible();
    await check(circle(p), '選んだ案が、いまの音').toHaveText('');
    await check(p.locator('#magnet .tag'), 'ほかの案は周りに').toHaveCount(many - 1);
    await check(p.locator('#magnet .tabs [aria-pressed=true]')).toHaveText('Track');
    await check(line(p), '音は変わらない').toHaveText(take);
    await check(keep(p), '引かなくても残せる').toBeEnabled();
    await fits(p);
    await shot(p, 'n4');
    await side(p, 'up').click();
    await check(line(p), '引いて変える').toHaveText(/density 0\.\d+/);
    await check(code(p), 'Keep するまで文字は変わらない').toHaveValue(was);
    await shot(p, 'n5');

    await p.click('#to-score');
    await check(button(p)).toBeFocused();
    await check(takes(p), '一覧は元のまま').toHaveCount(many);
    await check(takes(p).nth(1)).toHaveAttribute('aria-pressed', 'true');
    await check(trial(p)).toHaveText(name);
    await check(line(p), '引いた音も残る').toHaveText(/density 0\.\d+/);
    await p.click('#parts .end');
    await W(p, 400);
    await p.locator('#magnet .tag').first().click();
    await check(circle(p)).toHaveText('100');
    await check(line(p), 'ほかの案に重ねても、同じトラック').toHaveText(new RegExp(`^${name}: `));
    await keep(p).click();
    await check(code(p)).toHaveValue(new RegExp(`^${name}: `, 'm'));
    await check(p.locator('#magnet .tabs [aria-pressed=true]'), 'トラックになる').toHaveText(name);
    await check(side(p, 'up')).toBeVisible();
    await p.keyboard.press('Control+z');
    await check(code(p)).toHaveValue(was);
  });

test('中央に置いた案は、方向を決めて変奏を頼める。一覧で選び直せば外れる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await button(p).click();
  await role(p, 'Bass').click();
  await over(p);
  const many = await takes(p).count();
  await takes(p).first().click();
  const name = (await trial(p).textContent()) ?? '';
  await p.click('#parts .end');
  await side(p, 'left').click();
  await W(p, 500);
  await seek(p).click();
  await check.poll(async () => (await calls(p)).length).toBe(2);
  const asked = (await calls(p))[1];
  check(asked, '変奏として頼む').toMatch(/Rewrite/);
  check(asked, '曲に入っているものとして渡す').toContain(`${name}: `);
  check(asked).toMatch(/darker/);
  await p.click('#to-score');
  await takes(p).nth(1).click();
  await check(takes(p)).toHaveCount(many);
  await check(trial(p)).not.toHaveText(name);
  await takes(p).nth(1).click();
  await check(trial(p), '元の曲').toHaveCount(0);
  await check(p.locator('#pull')).toBeHidden();
});

test('案を選ばずに磁石へ移れば、軸はなく、案だけが並ぶ', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await button(p).click();
  await role(p, 'Any').click();
  await over(p);
  const many = await takes(p).count();
  await p.click('#parts .end');
  await check(p.locator('#magnet .tag')).toHaveCount(many);
  await check(side(p, 'up')).toBeHidden();
});

test('待つのをやめると、役割の一覧に戻る。トラックの磁石へ移れば閉じる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await button(p).click();
  await role(p, 'Any').click();
  await p.click('#parts .end');
  await check(msg(p)).toHaveText('止めました');
  await check(role(p, 'Any')).toBeVisible();
  await lift(p, 'bass').click();
  await p.click('#to-score');
  await check(p.locator('#parts')).toBeHidden();
  await check(button(p)).toHaveAttribute('aria-expanded', 'false');
});

test('頼めないと分かれば、帯を閉じて知らせる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light', 'deny');
  await button(p).click();
  await role(p, 'Bass').click();
  await check(p.locator('#parts')).toBeHidden();
  await check(msg(p)).not.toHaveText('');
});

test('何も書いていない曲でも、初めのパートを足せる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await code(p).fill('');
  await p.keyboard.press('Control+Enter');
  await check(p.locator('#lanes [data-name]')).toHaveCount(0);
  await button(p).click();
  await role(p, 'Melody').click();
  await over(p);
  await takes(p).first().click();
  await check(trial(p)).toBeInViewport();
  await keep(p).click();
  await check(code(p)).toHaveValue(/^\w+: /);
  await check(p.locator('#lanes [data-name]')).toHaveCount(1);
});

for (const [width, height] of [
  [1280, 860],
  [390, 800],
])
  test(`残す前に、下書きをその場で書き直す(${width})`, async ({ openMagnet }) => {
    const p = await openMagnet(width, height, 'dark');
    const was = await code(p).inputValue();
    await button(p).click();
    await role(p, 'Bass').click();
    await over(p);
    await takes(p).first().click();
    const name = (await trial(p).textContent()) ?? '';
    const first = (await line(p).textContent()) ?? '';
    await W(p, 300);
    await line(p).click();
    await check(line(p), 'その場で書ける').toBeFocused();
    await p.keyboard.press('Control+End');
    await p.keyboard.type(' | gain 0.2', { delay: 30 });
    await shot(p, 'n6');
    await W(p, 500);
    await check(line(p), '書いた文字はそのまま').toHaveText(`${first} | gain 0.2`);
    await check(line(p), '焦点も残る').toBeFocused();
    await check(takes(p).nth(1), '書いた文が、選んだ案の隣に加わる').toHaveAttribute('aria-pressed', 'true');
    await check(code(p), '曲のコードは変わらない').toHaveValue(was);

    await p.keyboard.type(' | nosuch');
    await check(line(p), '鳴らせない書きかけ').toHaveClass(/bad/);
    await check(keep(p), '残せない').toBeDisabled();
    await check(msg(p)).toContainText('nosuch');
    await fits(p);
    await shot(p, 'n7');
    await p.keyboard.press('Control+z');
    await check(line(p), 'Ctrl+Z は、書いている文に効く').not.toHaveText(/nosuch$/);
    await p.keyboard.type('qqq'); // 候補に当たらない語。候補が出ていれば、Esc は先にそれを閉じる
    await W(p, 500);
    await p.keyboard.press('Escape');
    await check(line(p), 'Esc で、最後に鳴った文へ戻る').toHaveText(`${first} | gain 0.2`);
    await check(keep(p)).toBeEnabled();

    // ほかの案を聴いても、書いた文は残る
    await takes(p).first().click();
    await check(line(p), '元の案も残っている').toHaveText(first);
    await takes(p).nth(1).click();
    await check(line(p)).toHaveText(`${first} | gain 0.2`);
    // 磁石の中央に置いてからも書ける。名前を変えてもよい
    await p.click('#parts .end');
    await W(p, 300);
    await line(p).click();
    await p.keyboard.press('Control+Home');
    await p.keyboard.type('my');
    await W(p, 600);
    await check(line(p)).toHaveText(new RegExp(`^my${name}: `));
    await check(line(p)).toBeFocused();
    await p.keyboard.press('Control+End');
    await p.keyboard.type(' | pan 0.1');
    await keep(p).click(); // 鳴るのを待たずに押す
    await check(code(p)).toHaveValue(new RegExp(`^my${name}: [^]*gain 0\\.2 \\| pan 0\\.1$`, 'm'));
  });

test('Retake で、同じ役割のまま考え直してもらう。来なければ前の案に戻る', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await button(p).click();
  await role(p, 'Bass').click();
  await check(p.locator('#parts .again'), '待つ間は押せない').toHaveAttribute('aria-disabled', 'true');
  await over(p);
  await takes(p).first().click();
  const note = (await takes(p).first().locator('span').textContent()) ?? '';
  const names = await takes(p).allTextContents();
  await check(p.locator('#parts .again')).toHaveText('Retake');
  await p.click('#parts .again');
  await check(trial(p), '元の曲に戻って待つ').toHaveCount(0);
  await check(p.locator('#parts .empty').first()).toBeVisible();
  await p.click('#parts .end'); // 一つも来ないうちに止める
  await check(takes(p), '前の案に戻る').toHaveText(names);
  await p.click('#parts .again');
  await over(p);
  check(await takes(p).count()).toBeGreaterThanOrEqual(3);
  const sent = (await calls(p)).at(-1) ?? '';
  check(sent, '同じ役割').toMatch(/Add a bass part/);
  check(sent, '前の案は避けてもらう').toContain(note);
});

test('Ctrl+Enter で、書いた下書きを残す', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await button(p).click();
  await role(p, 'Any').click();
  await over(p);
  await takes(p).first().click();
  await line(p).click();
  await p.keyboard.press('Control+End');
  await p.keyboard.type(' | gain 0.3');
  await p.keyboard.press('Control+Enter');
  await check(code(p)).toHaveValue(/\| gain 0\.3$/m);
  await check(p.locator('#pull')).toBeHidden();
});

test('キーだけで使っても、焦点を見失わない', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await button(p).click();
  await role(p, 'Any').click();
  await over(p);
  await check(p.locator('#parts .again')).toHaveAttribute('aria-disabled', 'false');
  await p.locator('#parts .again').focus();
  await p.keyboard.press('Enter');
  await check(p.locator('#parts .empty').first()).toBeVisible();
  await check(p.locator('#parts .again'), 'Retake を押しても').toBeFocused();
  await over(p);
  await check(p.locator('#parts .again'), '案がそろっても').toBeFocused();
  await takes(p).first().click();
  const name = (await trial(p).textContent()) ?? '';
  await p.locator('#acts button').first().focus();
  await p.keyboard.press('Enter');
  await check(trial(p), '戻すボタン').toHaveCount(0);
  check(await p.evaluate(() => document.activeElement !== document.body)).toBe(true);
  await takes(p).first().click();
  await line(p).click();
  await p.keyboard.press('Control+Enter');
  await check(lift(p, name), 'Ctrl+Enter で残した後').toBeFocused();
});

test('試聴が遅れて譜面を描き直しても、焦点は Part に残る', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await button(p).click();
  await role(p, 'Any').click();
  await over(p);
  // 続けて鳴らす分は、少し後に回る。案を選んだのと同じ処理の中で戻せば、描き直しは必ず焦点を移した後になる
  const then = await p.evaluate(() => {
    document.querySelector<HTMLElement>('#parts .take')!.click();
    const drop = document.querySelector<HTMLElement>('#acts button')!;
    drop.focus();
    const held = document.activeElement === drop;
    drop.click();
    return {
      held,
      moved: !!document.activeElement?.matches('#lanes .part'),
      waiting: !!document.querySelector('#lanes .trial'),
    };
  });
  check(then, '焦点を移した時点では、まだ描き直していない').toEqual({ held: true, moved: true, waiting: true });
  await check(trial(p), '描き直した').toHaveCount(0);
  await check(button(p)).toBeFocused();
});

test('譜面のボタンに焦点を置いて反映しても、同じボタンに残る', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await p.locator('#lanes .chop').first().click(); // 刻みの道具も並べる
  await check(p.locator('#lanes .grid').first()).toBeVisible();
  const lost = await p.evaluate(() => {
    const all = () => [...document.querySelectorAll<HTMLButtonElement>('#lanes button')];
    return all().flatMap((_, i) => {
      const was = all()[i];
      if (was.disabled) return [];
      was.focus();
      was.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
      const name = `${was.closest('li')?.dataset.name} ${was.className} ${was.value}`;
      if (was.isConnected) return [`${name} 描き直していない`];
      return document.activeElement === all()[i] ? [] : [name];
    });
  });
  check(lost, '焦点を失ったボタン').toEqual([]);
});

test('上限で断られたら、前の案は残る', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await button(p).click();
  await role(p, 'Bass').click();
  await over(p);
  const many = await takes(p).count();
  await p.evaluate(() => {
    const was = window.fetch;
    window.fetch = (u, o) => (o?.body ? Promise.resolve(new Response('', { status: 429 })) : was(u, o));
  });
  await p.click('#parts .back');
  await role(p, 'Melody').click();
  await check(msg(p)).not.toHaveText('');
  await check(takes(p)).toHaveCount(many, { timeout: 30_000 });
});
