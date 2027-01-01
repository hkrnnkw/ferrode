// 画面の上下: 上の譜面と磁石の切り替え、下に出たままのコード、境の線
import type { Page } from '@playwright/test';
import { check, code, example, fits, shot, W } from './kit.ts';
import { circle, side, test } from './magnet.ts';

const bar = (p: Page) => p.locator('#split');
const height = (p: Page, id: string) => p.locator(id).evaluate(e => e.getBoundingClientRect().height);
/** 境の線を dy だけ引く */
const pull = async (p: Page, dy: number) => {
  const r = await bar(p).boundingBox();
  if (!r) throw new Error('境の線がない');
  await p.mouse.move(r.x + 400, r.y + 4); // 線より少し下でもつかめる
  await p.mouse.down();
  await p.mouse.move(r.x + 400, r.y + 4 + dy / 2);
  await p.mouse.move(r.x + 400, r.y + 4 + dy);
  await p.mouse.up();
};

test('境を引く・半分に戻す・覚えている', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  const half = await height(p, '#score');
  check(Math.abs(half - (await height(p, '#lower'))), '初めは半分').toBeLessThanOrEqual(1);

  await pull(p, 90);
  check(Math.abs((await height(p, '#score')) - half - 90), '引いた分だけ伸びる').toBeLessThanOrEqual(1);
  await p.click('#to-magnet');
  check(Math.abs((await height(p, '#magnet')) - half - 90), '磁石に替えても、境は同じ所').toBeLessThanOrEqual(1);
  await p.reload();
  await check.poll(async () => Math.abs((await height(p, '#score')) - half - 90), '開き直しても残る').toBeLessThan(2);

  await bar(p).dblclick({ position: { x: 400, y: 1 } });
  check(await height(p, '#score'), 'ダブルクリックで半分').toBe(half);
  await p.reload();
  await check.poll(() => height(p, '#score'), '半分に戻したことも残る').toBe(half);

  await bar(p).focus();
  await p.keyboard.press('ArrowUp');
  await check(bar(p), 'キーでも動く').toHaveAttribute('aria-valuenow', '45');
  await p.keyboard.press('Enter');
  await check(bar(p), 'Enter で半分').toHaveAttribute('aria-valuenow', '50');

  await pull(p, -800);
  check(await height(p, '#score'), '上の端でも、譜面は残る').toBeGreaterThan(150);
  await shot(p, 'up');
  await pull(p, 800);
  check(await height(p, '#editor'), '下の端でも、コードは残る').toBeGreaterThan(100);
  await shot(p, 'down');
  await pull(p, -40);
  check(await height(p, '#editor'), '端で余分に引いた分は、溜まらない').toBeGreaterThan(139);
});

test('境を動かしても、譜面の行の高さは変わらない', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'dark');
  const size = () =>
    p.evaluate(() => {
      const box = document.querySelector('#score')!;
      const roll = document.querySelector('#roll')!;
      const lanes = document.querySelector('#lanes')!;
      return [box.clientHeight, roll.clientHeight, lanes.clientHeight, box.scrollHeight];
    });
  await code(p).fill('a: 0 3 5 <7 12> | acid\n');
  await p.click('#apply');
  const row = () =>
    p
      .locator('#lanes [data-name]')
      .first()
      .evaluate(e => e.getBoundingClientRect().height);
  const out = () => height(p, '#lanes .out');
  const was = [await row(), await out()];
  await pull(p, 100);
  check([await row(), await out()], '枠が高くなっても同じ').toEqual(was);
  const [box, ...inside] = await size();
  check(inside, '升目は枠の下まで続く').toEqual([box, box, box]);
  await example(p, 'Jungle');
  const many = [await row(), await out()];
  await pull(p, -220);
  check([await row(), await out()], '枠が低くなっても同じ').toEqual(many);
  const [low, roll, lanes, all] = await size();
  check([roll, lanes], '並びと絵の高さはそろう').toEqual([all, all]);
  check(all, '低ければ縦に送る').toBeGreaterThan(low);
});

test('境を引いている間も、譜面の絵は途切れない', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await p.click('#play');
  await W(p, 300);
  const blank = await bar(p).evaluate(async e => {
    const roll = document.querySelector<HTMLCanvasElement>('#roll')!;
    const y = e.getBoundingClientRect().top + 1;
    const send = (type: string, dy: number) =>
      e.dispatchEvent(new PointerEvent(type, { clientX: 400, clientY: y + dy, pointerId: 1, bubbles: true }));
    /** 小節番号の段に、何か描いてあるか */
    const drawn = () =>
      roll
        .getContext('2d')!
        .getImageData(0, 0, roll.width, 30)
        .data.some(v => v > 0);
    e.setPointerCapture = () => {};
    send('pointerdown', 0);
    const out: number[] = [];
    for (let i = 1; i <= 20; i++) {
      send('pointermove', i * 5);
      // 絵を描いて、画面に出した後
      await new Promise(r => requestAnimationFrame(() => setTimeout(r)));
      if (!drawn()) out.push(i);
    }
    send('pointerup', 100);
    return out;
  });
  check(blank, '消えたコマ').toEqual([]);
});

test('磁石を出したまま書く・反映する・曲を替える', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'dark');
  await p.click('#to-magnet');
  await code(p).fill('lead: 0 3 5 7 | acid\ndrum: x x x x | bd\n');
  await check(p.locator('#magnet'), '書いても磁石のまま').toBeVisible();
  await p.keyboard.press('Control+Enter');
  const on = p.locator('#magnet .tabs [aria-pressed=true]');
  await check(on, '引いていたトラックがなくなれば、初めのトラック').toHaveText('lead');
  await code(p).evaluate((c: HTMLTextAreaElement) => c.setSelectionRange(25, 25));
  await p.keyboard.press('Control+k');
  await check(on, 'カーソルのあるトラックへ').toHaveText('drum');
  await check(circle(p), '続けて引ける').toBeFocused();
  await side(p, 'up').click();
  await check(p.locator('#pull .line')).toHaveText(/density/);
  await p.focus('#code');
  await p.keyboard.press('Control+End');
  await p.keyboard.type('# more');
  await check(code(p), '寄せたまま書ける').toHaveValue(/# more$/);
  await check(p.locator('#pull'), '寄せたまま書ける').toBeVisible();
  await example(p, 'Dub kit');
  await check(p.locator('#magnet'), '曲を替えても磁石のまま').toBeVisible();
  await check(on).not.toHaveText('Part');
});

test('狭い画面でも、上下に分かれる', async ({ openMagnet }) => {
  const p = await openMagnet(390, 800, 'dark');
  for (const to of ['#to-magnet', '#to-score']) {
    await p.click(to);
    check(await height(p, '#editor'), `${to} でコードが見える`).toBeGreaterThan(150);
    await fits(p);
  }
});
