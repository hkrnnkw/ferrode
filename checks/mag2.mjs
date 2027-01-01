// 磁石の画面: 前からある操作との重なり、案なしで引くこと、鳴らしながらの重さ
import { code, msg, ok, runJobs, shot, W } from './kit.mjs';
import { done, line, me, names, openMagnet } from './magnet.mjs';
const jobs = {
  old: async () => {
    const p = await openMagnet(1280, 900, 'light');
    await p.click('#play');
    // 書きかけを残した操作
    await p.focus('#code');
    await p.keyboard.press('Control+End');
    await p.keyboard.type('\nnew: x x | bd');
    await W(p, 100);
    await p.click('li[data-name="kick"] .mute');
    const li = await p.$$eval('#lanes li[data-name]', l =>
      l.map(x => x.dataset.name + (x.className.includes('off') ? '-' : '')),
    );
    ok('消音だけ反映', li.includes('kick-') && !li.includes('new'), li.join());
    ok('Apply は待つ', await p.evaluate(() => document.querySelector('#apply').classList.contains('due')));
    ok('知らせ2', /Apply 待ち/.test(await msg(p)), await msg(p));
    ok('文字は両方', /^-kick/m.test(await code(p)) && /new:/.test(await code(p)));
    await p.keyboard.press('Control+Enter');
    await W(p, 200);
    ok('Apply で全部', (await p.$$eval('#lanes li[data-name]', l => l.map(x => x.dataset.name))).includes('new'));
    // 全体の消音
    await p.click('.hush');
    ok('消音', (await p.getAttribute('.hush', 'aria-pressed')) === 'true');
    const a = await p.textContent('#pos');
    await W(p, 900);
    ok('進み続ける', a !== (await p.textContent('#pos')));
    await shot(p, 't3');
    await p.click('.hush');
    ok('戻る', (await p.getAttribute('.hush', 'aria-pressed')) === 'false');
    // 言語
    ok('title 日本語', /再生/.test(await p.getAttribute('#play', 'title')));
    await p.click('#more');
    await W(p, 200);
    await shot(p, 't4');
    await p.click('#lang [value=en]');
    ok('title 英語', (await p.getAttribute('#play', 'title')) === 'Play / stop (Ctrl+.)');
    ok('知らせも英語', /applies/.test(await msg(p)));
    ok('曲例の説明も英語', /Acid/.test(await p.textContent('#examples')));
    await p.click('#lang [value=ja]');
    ok(
      '戻る',
      /再生/.test(await p.getAttribute('#play', 'title')) && /アシッド/.test(await p.textContent('#examples')),
    );
    await p.click('#lang [value=en]');
    await p.reload();
    await W(p, 500);
    ok('覚えている', (await p.getAttribute('#play', 'title')) === 'Play / stop (Ctrl+.)');
  },
  pull: async () => {
    const p = await openMagnet(1280, 860, 'light');
    const c0 = await code(p);
    await p.click('li[data-name="bass"] .spark');
    await W(p, 300);
    await shot(p, 'p0');
    const m = await me(p);
    const move = async (dx, dy) => {
      const a = await me(p);
      await p.mouse.move(...a);
      await p.mouse.down();
      for (let i = 1; i <= 8; i++) {
        await p.mouse.move(a[0] + ((m[0] + dx - a[0]) * i) / 8, a[1] + ((m[1] + dy - a[1]) * i) / 8);
        await W(p, 20);
      }
    };
    await p.click('#play');
    await move(240, -110);
    await W(p, 150);
    ok('引いている間に両方', /density 0\.\d+ \| tilt 0\.\d+/.test(await line(p)), await line(p));
    ok('頼んでいない', (await p.evaluate(() => calls.length)) === 0);
    console.log(await msg(p));
    await shot(p, 'p1');
    await p.mouse.up();
    await W(p, 400);
    const b = await me(p);
    ok('離しても残る', Math.hypot(b[0] - m[0] - 240, b[1] - m[1] + 110) < 3, b.join());
    ok('曲の文字は同じ', (await code(p)) === c0);
    await move(-300, 140);
    await W(p, 150);
    ok('左下', /density -0\.\d+ \| tilt -0\.\d+/.test(await line(p)), await line(p));
    ok('両方の辺が灯る', (await p.locator('.side[data-n]').count()) === 2);
    await shot(p, 'p2');
    await p.mouse.up();
    await p.click('#pull .keep');
    ok('Keep で文字に残る', /density -0\.\d+ \| tilt -/.test(await code(p)));
    await W(p, 300);
    await p.keyboard.press('Control+z');
    await W(p, 300);
    ok('取り消せる', (await code(p)) === c0);
    await p.click('#magnet .side.right');
    await W(p, 450);
    await p.click('#magnet .side.right');
    await W(p, 450);
    await p.click('#magnet .side.up');
    await W(p, 450);
    ok('言葉でも進む', /density 0\.33 \| tilt 0\.67/.test(await line(p)), await line(p));
    await p.locator('#magnet .odd input').fill('90');
    await W(p, 100);
    await shot(p, 'p3');
    await p.click('#magnet .seek');
    await W(p, 300);
    ok(
      '頼みに両方と Strange',
      await p.evaluate(() => /brighter.*67 of 100.*busier.*33 of 100.*strangeness 90/s.test(calls[0])),
    );
    ok('待つ間も音はそのまま', /tilt/.test(await line(p)));
    await shot(p, 'p5');
    await done(p);
    ok('4つ並ぶ', (await names(p)) === 4);
    await shot(p, 'p4');
    const q = await openMagnet(390, 800, 'dark');
    await q.click('li[data-name="bass"] .spark');
    await W(q, 200);
    await q.click('#magnet .side.left');
    await W(q, 400);
    await q.click('#magnet .side.down');
    await W(q, 400);
    await shot(q, 'p6');
    ok('390 はみ出し0', (await q.evaluate(() => document.documentElement.scrollWidth - innerWidth)) === 0);
  },
  heavy: async () => {
    const p = await openMagnet(1024, 700, 'dark');
    await p.click('#more');
    await p.click('#examples button:has-text("Jungle")');
    await W(p, 300);
    await p.click('#to-magnet');
    await W(p, 300);
    const names0 = await p.$$eval('#magnet .tabs button', l => l.map(x => x.textContent));
    await p.click('#magnet .tabs button:has-text("' + (names0.includes('bass') ? 'bass' : names0[0]) + '")');
    await p.click('#magnet .side.down');
    await W(p, 400);
    await p.click('#magnet .seek');
    await done(p);
    console.log('takes', await names(p), names0.join());
    const m = await me(p);
    const ms = await p.evaluate(async ([x, y]) => {
      const e = document.querySelector('#magnet .me');
      const f = (t, X, Y) =>
        e.dispatchEvent(new PointerEvent(t, { clientX: X, clientY: Y, pointerId: 1, bubbles: true }));
      e.setPointerCapture = () => {};
      f('pointerdown', x, y);
      const out = [];
      for (let i = 1; i <= 40; i++) {
        const a = performance.now();
        f('pointermove', x + i * 4, y - i * 3);
        out.push(performance.now() - a);
        await new Promise(r => setTimeout(r, 16));
      }
      f('pointerup', x, y);
      out.sort((a, b) => a - b);
      return [out[20], out[39]].map(v => v.toFixed(1));
    }, m);
    console.log('ms per move median/max', ms.join(' / '));
    ok('重くない', ms[0] < 16, ms.join());
    await shot(p, 'me');
  },
};
await runJobs(jobs);
