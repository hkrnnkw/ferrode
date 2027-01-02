// 画面の上下: 上の譜面と磁石の切り替え、下に出たままのコード、境の線
import type { Page } from '@playwright/test';
import { countBlanks, check, getCode, openExample, checkFit, getMsg, takeShot, wait } from './kit.ts';
import {
  getCircle,
  waitDone,
  getKeep,
  getLine,
  getMe,
  getSeek,
  getSide,
  lift,
  getTags,
  test,
  enter,
} from './magnet.ts';

const getBar = (p: Page) => p.locator('#split');
const getHeight = (p: Page, id: string) => p.locator(id).evaluate(e => e.getBoundingClientRect().height);
/** 境の線を dy だけ引く */
const pull = async (p: Page, dy: number) => {
  const r = await getBar(p).boundingBox();
  if (!r) throw new Error('境の線がない');
  await p.mouse.move(r.x + 400, r.y + 4); // 線より少し下でもつかめる
  await p.mouse.down();
  await p.mouse.move(r.x + 400, r.y + 4 + dy / 2);
  await p.mouse.move(r.x + 400, r.y + 4 + dy);
  await p.mouse.up();
};

test('境を引く・半分に戻す・覚えている', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  const half = await getHeight(p, '#score');
  check(Math.abs(half - (await getHeight(p, '#lower'))), '初めは半分').toBeLessThanOrEqual(1);

  await pull(p, 90);
  check(Math.abs((await getHeight(p, '#score')) - half - 90), '引いた分だけ伸びる').toBeLessThanOrEqual(1);
  await enter(p);
  check(Math.abs((await getHeight(p, '#magnet')) - half - 90), '磁石に替えても、境は同じ所').toBeLessThanOrEqual(1);
  await p.reload();
  await check
    .poll(async () => Math.abs((await getHeight(p, '#score')) - half - 90), '開き直しても残る')
    .toBeLessThan(2);

  await getBar(p).dblclick({ position: { x: 400, y: 1 } });
  check(await getHeight(p, '#score'), 'ダブルクリックで半分').toBe(half);
  await p.reload();
  await check.poll(() => getHeight(p, '#score'), '半分に戻したことも残る').toBe(half);

  await getBar(p).focus();
  await p.keyboard.press('ArrowUp');
  await check(getBar(p), 'キーでも動く').toHaveAttribute('aria-valuenow', '45');
  await p.keyboard.press('Enter');
  await check(getBar(p), 'Enter で半分').toHaveAttribute('aria-valuenow', '50');

  await pull(p, -800);
  check(await getHeight(p, '#score'), '上の端でも、譜面は残る').toBeGreaterThan(150);
  await takeShot(p, 'up');
  await pull(p, 800);
  check(await getHeight(p, '#editor'), '下の端でも、コードは残る').toBeGreaterThan(100);
  await takeShot(p, 'down');
  await pull(p, -40);
  check(await getHeight(p, '#editor'), '端で余分に引いた分は、溜まらない').toBeGreaterThan(139);
});

test('境を動かしても、譜面の行の高さは変わらない', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'dark');
  const getSize = () =>
    p.evaluate(() => {
      const box = document.querySelector('#score')!;
      const roll = document.querySelector('#roll')!;
      const lanes = document.querySelector('#lanes')!;
      return [box.clientHeight, roll.clientHeight, lanes.clientHeight, box.scrollHeight];
    });
  await getCode(p).fill('a: 0 3 5 <7 12> | acid\n');
  await p.click('#apply');
  const getRow = () =>
    p
      .locator('#lanes [data-name]')
      .first()
      .evaluate(e => e.getBoundingClientRect().height);
  const getOut = () => getHeight(p, '#lanes .out');
  const was = [await getRow(), await getOut()];
  await pull(p, 100);
  check([await getRow(), await getOut()], '枠が高くなっても同じ').toEqual(was);
  const [box, ...inside] = await getSize();
  check(inside, '升目は枠の下まで続く').toEqual([box, box, box]);
  await openExample(p, 'Siren');
  const many = [await getRow(), await getOut()];
  await pull(p, -220);
  check([await getRow(), await getOut()], '枠が低くなっても同じ').toEqual(many);
  const [low, roll, lanes, all] = await getSize();
  check([roll, lanes], '並びと絵の高さはそろう').toEqual([all, all]);
  check(all, '低ければ縦に送る').toBeGreaterThan(low);
});

test('境を引いている間も、譜面の絵は途切れない', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await p.click('#play');
  await wait(p, 300);
  for (const step of [5, -5]) check(await countBlanks(p, step), `消えたコマ(${step}px ずつ)`).toEqual([]);
});

test('磁石を出したまま書く・反映する・曲を替える', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'dark');
  await enter(p);
  await getCode(p).fill('lead: 0 3 5 7 | acid\ndrum: x x x x | bd\n');
  await check(p.locator('#magnet'), '書いても磁石のまま').toBeVisible();
  await p.keyboard.press('Control+Enter');
  const on = p.locator('#magnet .tabs [aria-pressed=true]');
  await check(on, '引いていたトラックがなくなれば、初めのトラック').toHaveText('lead');
  await getCode(p).evaluate((c: HTMLTextAreaElement) => c.setSelectionRange(25, 25));
  await p.keyboard.press('Control+i');
  await check(on, 'カーソルのあるトラックへ').toHaveText('drum');
  await check(getCircle(p), '続けて引ける').toBeFocused();
  await getSide(p, 'up').click();
  await check(p.locator('#pull .line')).toHaveText(/density/);
  await p.focus('#code');
  await p.keyboard.press('Control+End');
  await p.keyboard.type('# more');
  await check(getCode(p), '寄せたまま書ける').toHaveValue(/# more$/);
  await check(p.locator('#pull'), '寄せたまま書ける').toBeVisible();
  await openExample(p, 'Dub kit');
  await check(p.locator('#magnet'), '曲を替えても磁石のまま').toBeVisible();
  await check(on).not.toHaveText('Track');
});

const getOn = (p: Page) => p.locator('#magnet .tabs [aria-pressed=true]');

test('引いている行を書き損じても、案は残り、直せばまた引ける', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'dark', 'ok', 'en');
  const was = await getCode(p).inputValue();
  await lift(p, 'bass').click();
  await getSeek(p).click();
  await waitDone(p);
  const many = await getTags(p).count();
  check(many).toBeGreaterThan(2);
  await getCode(p).fill(was.replace(/^bass: .*$/m, 'bass: <0 0 ('));
  await p.keyboard.press('Control+Enter');
  await check(getOn(p), '書き損じても移らない').toHaveText('bass');
  await check(getTags(p), '案は残る').toHaveCount(many);
  await getSide(p, 'up').click();
  await check(getMsg(p), '直すまでは引けない').toHaveText(/^The line of bass has an error/);
  await check(p.locator('#pull')).toBeHidden();
  await getCode(p).fill(was);
  await p.keyboard.press('Control+Enter');
  await check(getOn(p)).toHaveText('bass');
  await check(getTags(p), '直しても残る').toHaveCount(many);
  await wait(p, 400);
  await getSide(p, 'up').click();
  await check(getLine(p), 'また引ける').toHaveText(/density|toward/);
});

test('注釈から頼んだパートは、書き足した後でも注釈の次に入る。取り消せばパートに戻る', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  const song = '# a warm pad\nkick: x x x x | bd\n';
  await getCode(p).fill(song);
  await getCode(p).evaluate((c: HTMLTextAreaElement) => c.setSelectionRange(3, 3));
  await p.keyboard.press('Control+i');
  await waitDone(p);
  await getCode(p).fill(`# night song, second draft\n${song}`);
  await p.keyboard.press('Control+Enter');
  await getTags(p).first().click();
  await check(getCircle(p)).toHaveText('100');
  await getKeep(p).click();
  await check(getCode(p)).toHaveValue(/^# night song, second draft\n# a warm pad\n\w+: [^]*\nkick: x x x x \| bd\n$/);
  await check(getOn(p)).not.toHaveText('Track');
  await p.keyboard.press('Control+z');
  await check(getCode(p)).toHaveValue(`# night song, second draft\n${song}`);
  await check(getOn(p), '取り消せばパートに戻る').toHaveText('Track');
});

test('円を引いたまま境を動かしても、円は舞台の中にいて、音は変わらない', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'dark');
  await enter(p);
  const [x, y] = await getMe(p);
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + 200, y - 115, { steps: 5 });
  await p.mouse.up();
  const was = await getLine(p).textContent();
  for (const dy of [-400, 300]) {
    await pull(p, dy);
    const [stage, disc] = await Promise.all(
      ['#magnet .view', '#magnet .me'].map(s =>
        p.locator(s).evaluate(e => e.getBoundingClientRect().toJSON() as DOMRect),
      ),
    );
    const mid = disc.top + disc.height / 2;
    check(mid, `${dy}: 円の中心が見えている`).toBeGreaterThan(stage.top);
    check(mid, `${dy}: 円の中心が見えている`).toBeLessThan(stage.bottom);
    await check(getLine(p), `${dy}: 文は同じ`).toHaveText(was ?? '');
  }
});

test('境を引いても、書いている所から焦点は移らず、候補は閉じる', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getCode(p).fill('');
  await getCode(p).pressSequentially('kick: x | ro');
  await check(p.locator('.offers')).toBeVisible();
  await pull(p, 90);
  await check(p.locator('.offers'), '元の場所に残らない').toBeHidden();
  await check(getCode(p)).toBeFocused();
  const was = await getBar(p).getAttribute('aria-valuenow');
  await p.keyboard.press('Enter');
  await p.keyboard.type('hat');
  await check(getCode(p), '続けて打てる').toHaveValue('kick: x | ro\nhat');
  await check(getBar(p), 'Enter で半分に戻らない').toHaveAttribute('aria-valuenow', was ?? '');
});

for (const [width, height] of [
  [844, 390],
  [1280, 420],
  [375, 553],
])
  test(`低い窓でも、下半分は下に切れず、磁石は端まで引ける(${width}×${height})`, async ({ openMagnet }) => {
    const p = await openMagnet(width, height, 'light');
    const checkFoot = (name: string) =>
      check
        .poll(() => p.locator('#lower').evaluate(e => innerHeight - e.getBoundingClientRect().bottom), name)
        .toBeCloseTo(0, 0);
    await checkFoot('譜面');
    await pull(p, 400);
    await checkFoot('境を下の端まで引く');
    await getBar(p).dblclick({ position: { x: 300, y: 1 } });
    await enter(p);
    await checkFoot('磁石');
    for (const to of ['down', 'up'] as const) {
      await getSide(p, to).scrollIntoViewIfNeeded();
      const hit = await getSide(p, to).evaluate(e => {
        const r = e.getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e;
      });
      check(hit, `${to} を押せる`).toBe(true);
    }
    await getCircle(p).focus();
    for (let i = 0; i < 12; i++) await p.keyboard.press('ArrowUp');
    await check(getLine(p), '上の端まで引ける').toHaveText(/density 1$/);
    await checkFoot('下書きが出ている');
    await takeShot(p, 'low');
  });

test('狭い画面でも、上下に分かれる', async ({ openMagnet }) => {
  const p = await openMagnet(390, 800, 'dark');
  for (const to of ['#lanes .magnet >> nth=0', '#to-score']) {
    await p.click(to);
    check(await getHeight(p, '#editor'), `${to} でコードが見える`).toBeGreaterThan(150);
    await checkFit(p);
  }
});
