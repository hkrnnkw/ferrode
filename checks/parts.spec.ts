// 譜面のまま新しいパートを足す: 役割を選ぶ、聴き比べる、残す、やめる、磁石へ移る
import { type Page } from '@playwright/test';
import { check, getCode, runDeed, checkFit, getMsg, takeShot, wait } from './kit.ts';
import { getCalls, getCircle, getKeep, lift, getLine, getSeek, getSide, test } from './magnet.ts';

const getButton = (p: Page) => p.locator('#lanes .out .part');
const getRole = (p: Page, name: string) => p.locator('#parts .role', { hasText: name });
const getTakes = (p: Page) => p.locator('#parts .take');
const getTrial = (p: Page) => p.locator('#lanes .trial');
/** 待つのをやめるボタンが、磁石へ移るボタンに替わるまで待つ */
const waitForEnd = (p: Page) =>
  check(p.locator('#parts .end'), '答え終わる').toHaveAttribute('title', /混ぜる/, { timeout: 30_000 });

for (const [width, height, scheme] of [
  [1280, 860, 'dark'],
  [390, 800, 'light'],
] as const)
  test(`役割を選び、聴き比べて、残す(${width})`, async ({ openMagnet }) => {
    const p = await openMagnet(width, height, scheme);
    const was = await getCode(p).inputValue();
    await getButton(p).click();
    await check(p.locator('#score'), '譜面のまま').toBeVisible();
    await check(p.locator('#magnet')).toBeHidden();
    await check(getButton(p)).toHaveAttribute('aria-expanded', 'true');
    await check(getRole(p, 'Any'), '続けてキーで選べる').toBeFocused();
    check(await getCalls(p), '開くだけでは頼まない').toHaveLength(0);
    await checkFit(p);
    await takeShot(p, 'n1');
    await getRole(p, 'Bass').click();
    await check(p.locator('#parts .empty').first(), '案の場所を空けて待つ').toBeVisible();
    await takeShot(p, 'n2');
    await waitForEnd(p);
    check((await getCalls(p))[0], '役割が頼みになる').toMatch(/Add a bass part/);
    check(await getTakes(p).count(), '案が並ぶ').toBeGreaterThanOrEqual(3);
    await check(getMsg(p)).toHaveText('案を押すと、曲に混ざって鳴ります');

    await getTakes(p).first().click();
    await check(getTakes(p).first()).toHaveAttribute('aria-pressed', 'true');
    await check(getTrial(p), '譜面に仮の行が出る').toBeInViewport();
    await check(p.locator('body'), '鳴り始める').toHaveClass(/(^| )on( |$)/);
    await check(getLine(p), 'コードに入る行が見える').toHaveText(/^\w+: /);
    await check(getCode(p), '文字は変わらない').toHaveValue(was);
    const first = await getLine(p).textContent();
    await wait(p, 400);
    await checkFit(p);
    await takeShot(p, 'n3');
    await getTakes(p).nth(1).click();
    await check(getLine(p), '別の案に替わる').not.toHaveText(first ?? '');
    await check(getTrial(p)).toHaveCount(1);
    await getTakes(p).nth(1).click();
    await check(getTrial(p), 'もう一度押せば元の曲').toHaveCount(0);
    await check(p.locator('#pull')).toBeHidden();

    await getTakes(p).first().click();
    const name = (await getTrial(p).textContent()) ?? '';
    if (width > 560) await getKeep(p).click();
    else {
      await getKeep(p).focus();
      await p.keyboard.press('Enter');
    }
    await check(getCode(p), 'コードに入る').toHaveValue(new RegExp(`^${name}: `, 'm'));
    await check(p.locator('#parts'), '帯は閉じる').toBeHidden();
    await check(getTrial(p)).toHaveCount(0);
    await check(lift(p, name), '本物のトラックになり、続きを引ける').toBeFocused();
    await p.keyboard.press('Control+z');
    await check(getCode(p), '取り消せる').toHaveValue(was);
  });

test('Esc で元の音、もう一度で閉じる。開き直せば、案は残っている', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getButton(p).click();
  await getRole(p, 'Melody').click();
  await waitForEnd(p);
  const many = await getTakes(p).count();
  await getTakes(p).first().click();
  await check(getTrial(p)).toHaveCount(1);
  await p.keyboard.press('Escape');
  await check(getTrial(p), '元の音').toHaveCount(0);
  await check(getTakes(p), '帯は開いたまま').toHaveCount(many);
  await p.keyboard.press('Escape');
  await check(p.locator('#parts')).toBeHidden();
  await check(getButton(p)).toBeFocused();
  await getButton(p).click();
  await check(getTakes(p)).toHaveCount(many);
  await p.click('#parts .back');
  await check(getRole(p, 'Drums'), 'ほかの役割も頼める').toBeVisible();
  check(await getCalls(p), '頼み直してはいない').toHaveLength(1);
});

for (const [width, height] of [
  [1280, 860],
  [390, 800],
])
  test(`選んだ案を磁石の中央に移し、四方向に引いて、残す(${width})`, async ({ openMagnet }) => {
    const p = await openMagnet(width, height, 'dark');
    const was = await getCode(p).inputValue();
    await getButton(p).click();
    await getRole(p, 'Texture').click();
    await waitForEnd(p);
    const many = await getTakes(p).count();
    await getTakes(p).nth(1).click();
    const name = (await getTrial(p).textContent()) ?? '';
    const take = (await getLine(p).textContent()) ?? '';
    await p.click('#parts .end');
    await check(p.locator('#magnet')).toBeVisible();
    await check(p.locator('#parts')).toBeHidden();
    for (const to of ['left', 'right', 'up', 'down'] as const) await check(getSide(p, to), to).toBeVisible();
    await check(getCircle(p), '選んだ案が、いまの音').toHaveText('');
    await check(p.locator('#magnet .tag'), 'ほかの案は周りに').toHaveCount(many - 1);
    await check(p.locator('#magnet .tabs [aria-pressed=true]')).toHaveText('Track');
    await check(getLine(p), '音は変わらない').toHaveText(take);
    await check(getKeep(p), '引かなくても残せる').toBeEnabled();
    await checkFit(p);
    await takeShot(p, 'n4');
    await getSide(p, 'up').click();
    await check(getLine(p), '引いて変える').toHaveText(/density 0\.\d+/);
    await check(getCode(p), 'Keep するまで文字は変わらない').toHaveValue(was);
    await takeShot(p, 'n5');

    await p.click('#to-score');
    await check(getButton(p)).toBeFocused();
    await check(getTakes(p), '一覧は元のまま').toHaveCount(many);
    await check(getTakes(p).nth(1)).toHaveAttribute('aria-pressed', 'true');
    await check(getTrial(p)).toHaveText(name);
    await check(getLine(p), '引いた音も残る').toHaveText(/density 0\.\d+/);
    await p.click('#parts .end');
    await wait(p, 400);
    await p.locator('#magnet .tag').first().click();
    await check(getCircle(p)).toHaveText('100');
    await check(getLine(p), 'ほかの案に重ねても、同じトラック').toHaveText(new RegExp(`^${name}: `));
    await getKeep(p).click();
    await check(getCode(p)).toHaveValue(new RegExp(`^${name}: `, 'm'));
    await check(p.locator('#magnet .tabs [aria-pressed=true]'), 'トラックになる').toHaveText(name);
    await check(getSide(p, 'up')).toBeVisible();
    await p.keyboard.press('Control+z');
    await check(getCode(p)).toHaveValue(was);
  });

test('中央に置いた案は、方向を決めて変奏を頼める。一覧で選び直せば外れる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getButton(p).click();
  await getRole(p, 'Bass').click();
  await waitForEnd(p);
  const many = await getTakes(p).count();
  await getTakes(p).first().click();
  const name = (await getTrial(p).textContent()) ?? '';
  await p.click('#parts .end');
  await getSide(p, 'left').click();
  await wait(p, 500);
  await getSeek(p).click();
  await check.poll(async () => (await getCalls(p)).length).toBe(2);
  const asked = (await getCalls(p))[1];
  check(asked, '変奏として頼む').toMatch(/Rewrite/);
  check(asked, '曲に入っているものとして渡す').toContain(`${name}: `);
  check(asked).toMatch(/darker/);
  await p.click('#to-score');
  await getTakes(p).nth(1).click();
  await check(getTakes(p)).toHaveCount(many);
  await check(getTrial(p)).not.toHaveText(name);
  await getTakes(p).nth(1).click();
  await check(getTrial(p), '元の曲').toHaveCount(0);
  await check(p.locator('#pull')).toBeHidden();
});

test('案を選ばずに磁石へ移れば、軸はなく、案だけが並ぶ', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getButton(p).click();
  await getRole(p, 'Any').click();
  await waitForEnd(p);
  const many = await getTakes(p).count();
  await p.click('#parts .end');
  await check(p.locator('#magnet .tag')).toHaveCount(many);
  await check(getSide(p, 'up')).toBeHidden();
});

test('待つのをやめると、役割の一覧に戻る。トラックの磁石へ移れば閉じる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getButton(p).click();
  await getRole(p, 'Any').click();
  await p.click('#parts .end');
  await check(getMsg(p)).toHaveText('止めました');
  await check(getRole(p, 'Any')).toBeVisible();
  await lift(p, 'bass').click();
  await p.click('#to-score');
  await check(p.locator('#parts')).toBeHidden();
  await check(getButton(p)).toHaveAttribute('aria-expanded', 'false');
});

test('頼めないと分かれば、帯を閉じて知らせる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light', 'deny');
  await getButton(p).click();
  await getRole(p, 'Bass').click();
  await check(p.locator('#parts')).toBeHidden();
  await check(getMsg(p)).not.toHaveText('');
});

test('何も書いていない曲でも、初めのパートを足せる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getCode(p).fill('');
  await p.keyboard.press('Control+Enter');
  await check(p.locator('#lanes [data-name]')).toHaveCount(0);
  await getButton(p).click();
  await getRole(p, 'Melody').click();
  await waitForEnd(p);
  await getTakes(p).first().click();
  await check(getTrial(p)).toBeInViewport();
  await getKeep(p).click();
  await check(getCode(p)).toHaveValue(/^\w+: /);
  await check(p.locator('#lanes [data-name]')).toHaveCount(1);
});

for (const [width, height] of [
  [1280, 860],
  [390, 800],
])
  test(`残す前に、下書きをその場で書き直す(${width})`, async ({ openMagnet }) => {
    const p = await openMagnet(width, height, 'dark');
    const was = await getCode(p).inputValue();
    await getButton(p).click();
    await getRole(p, 'Bass').click();
    await waitForEnd(p);
    await getTakes(p).first().click();
    const name = (await getTrial(p).textContent()) ?? '';
    const first = (await getLine(p).textContent()) ?? '';
    await wait(p, 300);
    await getLine(p).click();
    await check(getLine(p), 'その場で書ける').toBeFocused();
    await p.keyboard.press('Control+End');
    await p.keyboard.type(' | gain 0.2', { delay: 30 });
    await takeShot(p, 'n6');
    await wait(p, 500);
    await check(getLine(p), '書いた文字はそのまま').toHaveText(`${first} | gain 0.2`);
    await check(getLine(p), '焦点も残る').toBeFocused();
    await check(getTakes(p).nth(1), '書いた文が、選んだ案の隣に加わる').toHaveAttribute('aria-pressed', 'true');
    await check(getCode(p), '曲のコードは変わらない').toHaveValue(was);

    await p.keyboard.type(' | nosuch');
    await check(getLine(p), '鳴らせない書きかけ').toHaveClass(/bad/);
    await check(getKeep(p), '残せない').toBeDisabled();
    await check(getMsg(p)).toContainText('nosuch');
    await checkFit(p);
    await takeShot(p, 'n7');
    await p.keyboard.press('Control+z');
    await check(getLine(p), 'Ctrl+Z は、書いている文に効く').not.toHaveText(/nosuch$/);
    await p.keyboard.type('qqq'); // 候補に当たらない語。候補が出ていれば、Esc は先にそれを閉じる
    await wait(p, 500);
    await p.keyboard.press('Escape');
    await check(getLine(p), 'Esc で、最後に鳴った文へ戻る').toHaveText(`${first} | gain 0.2`);
    await check(getKeep(p)).toBeEnabled();

    // ほかの案を聴いても、書いた文は残る
    await getTakes(p).first().click();
    await check(getLine(p), '元の案も残っている').toHaveText(first);
    await getTakes(p).nth(1).click();
    await check(getLine(p)).toHaveText(`${first} | gain 0.2`);
    // 磁石の中央に置いてからも書ける。名前を変えてもよい
    await p.click('#parts .end');
    await wait(p, 300);
    await getLine(p).click();
    await p.keyboard.press('Control+Home');
    await p.keyboard.type('my');
    await wait(p, 600);
    await check(getLine(p)).toHaveText(new RegExp(`^my${name}: `));
    await check(getLine(p)).toBeFocused();
    await p.keyboard.press('Control+End');
    await p.keyboard.type(' | pan 0.1');
    await getKeep(p).click(); // 鳴るのを待たずに押す
    await check(getCode(p)).toHaveValue(new RegExp(`^my${name}: [^]*gain 0\\.2 \\| pan 0\\.1$`, 'm'));
  });

test('Retake で、同じ役割のまま考え直してもらう。来なければ前の案に戻る', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getButton(p).click();
  await getRole(p, 'Bass').click();
  await check(p.locator('#parts .again'), '待つ間は押せない').toHaveAttribute('aria-disabled', 'true');
  await waitForEnd(p);
  await getTakes(p).first().click();
  const note = (await getTakes(p).first().locator('span').textContent()) ?? '';
  const names = await getTakes(p).allTextContents();
  await check(p.locator('#parts .again')).toHaveText('Retake');
  await p.click('#parts .again');
  await check(getTrial(p), '元の曲に戻って待つ').toHaveCount(0);
  await check(p.locator('#parts .empty').first()).toBeVisible();
  await p.click('#parts .end'); // 一つも来ないうちに止める
  await check(getTakes(p), '前の案に戻る').toHaveText(names);
  await p.click('#parts .again');
  await waitForEnd(p);
  check(await getTakes(p).count()).toBeGreaterThanOrEqual(3);
  const sent = (await getCalls(p)).at(-1) ?? '';
  check(sent, '同じ役割').toMatch(/Add a bass part/);
  check(sent, '前の案は避けてもらう').toContain(note);
});

test('Ctrl+Enter で、書いた下書きを残す', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getButton(p).click();
  await getRole(p, 'Any').click();
  await waitForEnd(p);
  await getTakes(p).first().click();
  await getLine(p).click();
  await p.keyboard.press('Control+End');
  await p.keyboard.type(' | gain 0.3');
  await p.keyboard.press('Control+Enter');
  await check(getCode(p)).toHaveValue(/\| gain 0\.3$/m);
  await check(p.locator('#pull')).toBeHidden();
});

test('キーだけで使っても、焦点を見失わない', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getButton(p).click();
  await getRole(p, 'Any').click();
  await waitForEnd(p);
  await check(p.locator('#parts .again')).toHaveAttribute('aria-disabled', 'false');
  await p.locator('#parts .again').focus();
  await p.keyboard.press('Enter');
  await check(p.locator('#parts .empty').first()).toBeVisible();
  await check(p.locator('#parts .again'), 'Retake を押しても').toBeFocused();
  await waitForEnd(p);
  await check(p.locator('#parts .again'), '案がそろっても').toBeFocused();
  await getTakes(p).first().click();
  const name = (await getTrial(p).textContent()) ?? '';
  await p.locator('#acts button').first().focus();
  await p.keyboard.press('Enter');
  await check(getTrial(p), '戻すボタン').toHaveCount(0);
  check(await p.evaluate(() => document.activeElement !== document.body)).toBe(true);
  await getTakes(p).first().click();
  await getLine(p).click();
  await p.keyboard.press('Control+Enter');
  await check(lift(p, name), 'Ctrl+Enter で残した後').toBeFocused();
});

test('試聴が遅れて譜面を描き直しても、焦点は Part に残る', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getButton(p).click();
  await getRole(p, 'Any').click();
  await waitForEnd(p);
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
  await check(getTrial(p), '描き直した').toHaveCount(0);
  await check(getButton(p)).toBeFocused();
});

test('譜面のボタンに焦点を置いて反映しても、同じボタンに残る', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await runDeed(p, 'kick', 'chop'); // 刻みの道具も並べる
  await check(p.locator('#lanes .grid').first()).toBeVisible();
  const lost = await p.evaluate(() => {
    const listAll = () => [...document.querySelectorAll<HTMLButtonElement>('#lanes button')];
    return listAll().flatMap((_, i) => {
      const was = listAll()[i];
      if (was.disabled) return [];
      was.focus();
      was.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
      const name = `${was.closest('li')?.dataset.name} ${was.className} ${was.value}`;
      if (was.isConnected) return [`${name} 描き直していない`];
      return document.activeElement === listAll()[i] ? [] : [name];
    });
  });
  check(lost, '焦点を失ったボタン').toEqual([]);
});

test('上限で断られたら、前の案は残る', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getButton(p).click();
  await getRole(p, 'Bass').click();
  await waitForEnd(p);
  const many = await getTakes(p).count();
  await p.evaluate(() => {
    const fetchOriginal = window.fetch;
    window.fetch = (u, o) => (o?.body ? Promise.resolve(new Response('', { status: 429 })) : fetchOriginal(u, o));
  });
  await p.click('#parts .back');
  await getRole(p, 'Melody').click();
  await check(getMsg(p)).not.toHaveText('');
  await check(getTakes(p)).toHaveCount(many, { timeout: 30_000 });
});
