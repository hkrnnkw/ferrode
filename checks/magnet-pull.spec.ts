// 磁石の画面: 前からある操作との重なり、案なしで引くこと、鳴らしながらの重さ
import { apply, check, code, DUE, example, fits, msg, note, shot, W } from './kit.ts';
import { calls, circle, done, keep, line, me, seek, side, spark, tags, test } from './magnet.ts';

test('書きかけを残した消音、全体の消音、言語', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 900, 'light');
  const hush = p.locator('.hush');
  const play = p.locator('#play');
  await play.click();
  await p.focus('#code');
  await p.keyboard.press('Control+End');
  await p.keyboard.type('\nnew: x x | bd');
  await W(p, 100);
  await p.click('li[data-name="kick"] .mute');
  await check(p.locator('#lanes li[data-name="kick"]'), '消音だけ反映').toHaveClass(/off/);
  await check(p.locator('#lanes li[data-name="new"]'), '消音だけ反映').toHaveCount(0);
  await check(apply(p), 'Apply は待つ').toHaveClass(DUE);
  await check(msg(p), '知らせ').toHaveText(/Apply 待ち/);
  await check(code(p), '文字は両方').toHaveValue(/^-kick/m);
  await check(code(p), '文字は両方').toHaveValue(/new:/);
  await p.keyboard.press('Control+Enter');
  await check(p.locator('#lanes li[data-name="new"]'), 'Apply で全部').toHaveCount(1);
  await W(p, 200);

  await hush.click();
  await check(hush, '消音').toHaveAttribute('aria-pressed', 'true');
  const pos = (await p.locator('#pos').textContent()) ?? '';
  await W(p, 900);
  await check(p.locator('#pos'), '進み続ける').not.toHaveText(pos);
  await shot(p, 't3');
  await hush.click();
  await check(hush, '戻る').toHaveAttribute('aria-pressed', 'false');

  await check(play, 'title 日本語').toHaveAttribute('title', /再生/);
  await p.click('#more');
  await W(p, 200);
  await shot(p, 't4');
  await p.click('#lang [value=en]');
  await check(play, 'title 英語').toHaveAttribute('title', 'Play / stop (Ctrl+.)');
  await check(msg(p), '前の言葉の知らせは残さない').toHaveText('');
  await check(p.locator('#examples'), '曲例の説明も英語').toHaveText(/Acid/);
  await p.click('#lang [value=ja]');
  await check(play, '戻る').toHaveAttribute('title', /再生/);
  await check(p.locator('#examples'), '戻る').toHaveText(/アシッド/);
  await p.click('#lang [value=en]');
  await p.reload();
  await check(play, '覚えている').toHaveAttribute('title', 'Play / stop (Ctrl+.)');
  await hush.click();
  await check(msg(p), '知らせも英語').toHaveText('Sound off');
});

test('案なしで引き、残してから頼む', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  const c0 = await code(p).inputValue();
  await spark(p, 'bass').click();
  await W(p, 300);
  await shot(p, 'p0');
  const m = await me(p);
  const move = async (dx: number, dy: number) => {
    const a = await me(p);
    await p.mouse.move(...a);
    await p.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await p.mouse.move(a[0] + ((m[0] + dx - a[0]) * i) / 8, a[1] + ((m[1] + dy - a[1]) * i) / 8);
      await W(p, 20);
    }
  };
  await p.click('#play');
  await move(240, -40);
  await W(p, 150);
  await check(line(p), '引いている間に両方').toHaveText(/density 0\.\d+ \| tilt 0\.\d+/);
  check(await calls(p), '頼んでいない').toHaveLength(0);
  note('知らせ', await msg(p).textContent());
  await shot(p, 'p1');
  await p.mouse.up();
  await W(p, 400);
  const b = await me(p);
  check(Math.hypot(b[0] - m[0] - 240, b[1] - m[1] + 40), '離しても残る').toBeLessThan(3);
  await check(code(p), '曲の文字は同じ').toHaveValue(c0);
  await move(-300, 40);
  await W(p, 150);
  await check(line(p), '左下').toHaveText(/density -0\.\d+ \| tilt -0\.\d+/);
  await check(p.locator('.side[data-n]'), '両方の辺が灯る').toHaveCount(2);
  await shot(p, 'p2');
  await p.mouse.up();
  await keep(p).click();
  await check(code(p), 'Keep で文字に残る').toHaveValue(/density -0\.\d+ \| tilt -/);
  await W(p, 300);
  await p.keyboard.press('Control+z');
  await check(code(p), '取り消せる').toHaveValue(c0);
  await W(p, 300);
  for (const to of ['right', 'right', 'up'] as const) {
    await side(p, to).click();
    await W(p, 450);
  }
  await check(line(p), '言葉でも進む').toHaveText(/density 0\.33 \| tilt 0\.67/);
  await p.locator('#magnet .odd input').fill('90');
  await W(p, 100);
  await shot(p, 'p3');
  await seek(p).click();
  await check
    .poll(async () => (await calls(p))[0], '頼みに両方と Strange')
    .toMatch(/brighter.*67 of 100.*busier.*33 of 100.*strangeness 90/s);
  await W(p, 300);
  await check(line(p), '待つ間も音はそのまま').toHaveText(/tilt/);
  await shot(p, 'p5');
  await done(p);
  await check(tags(p), '4つ並ぶ').toHaveCount(4);
  await shot(p, 'p4');
});

test('狭い画面で引く', async ({ openMagnet }) => {
  const p = await openMagnet(390, 800, 'dark');
  await spark(p, 'bass').click();
  await W(p, 200);
  await side(p, 'left').click();
  await W(p, 400);
  await side(p, 'down').click();
  await W(p, 400);
  await shot(p, 'p6');
  await fits(p);
});

test('音の多い曲でも、引く操作が重くない', async ({ openMagnet }) => {
  const p = await openMagnet(1024, 700, 'dark');
  await example(p, 'Siren');
  await W(p, 300);
  await p.click('#to-magnet');
  await W(p, 300);
  const names = await p.locator('#magnet .tabs button').allTextContents();
  await p.click(`#magnet .tabs button:has-text("${names.includes('bass') ? 'bass' : names[0]}")`);
  await side(p, 'down').click();
  await W(p, 400);
  await seek(p).click();
  await done(p);
  note('takes', `${await tags(p).count()} / ${names.join()}`);
  const [median, max] = await circle(p).evaluate(
    async (e, [x, y]) => {
      const f = (t: string, X: number, Y: number) =>
        e.dispatchEvent(new PointerEvent(t, { clientX: X, clientY: Y, pointerId: 1, bubbles: true }));
      e.setPointerCapture = () => {};
      f('pointerdown', x, y);
      const out: number[] = [];
      for (let i = 1; i <= 40; i++) {
        const a = performance.now();
        f('pointermove', x + i * 4, y - i * 3);
        out.push(performance.now() - a);
        await new Promise(r => setTimeout(r, 16));
      }
      f('pointerup', x, y);
      out.sort((a, b) => a - b);
      return [out[20], out[39]];
    },
    await me(p),
  );
  note('1 回動かすのにかかる時間(ミリ秒)', `中央値 ${median.toFixed(1)}、最大 ${max.toFixed(1)}`);
  check(median, '重くない').toBeLessThan(16);
  await shot(p, 'me');
});
