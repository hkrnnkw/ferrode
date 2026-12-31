// 磁石の画面: 頼む・引く・残す・戻す、新しいパート、狭い画面、頼めないとき
import { code, msg, ok, runJobs, shot, W } from './kit.mjs';
import { done, glide, line, me, names, openMagnet, tag } from './magnet.mjs';
const jobs = {
  main: async () => {
    const p = await openMagnet(1280, 860, 'light');
    const c0 = await code(p);
    ok('切り替えが見える', await p.isVisible('#to-magnet'));
    await p.click('li[data-name="bass"] .spark');
    await W(p, 300);
    ok('磁石が開く', (await p.isVisible('#magnet .stage')) && (await p.isHidden('#score')));
    ok('開くだけでは頼まない', (await p.evaluate(() => calls.length)) === 0);
    await shot(p, 'm0');
    await p.click('#magnet .side.left');
    await W(p, 400);
    await p.click('#magnet .seek');
    await W(p, 150);
    await shot(p, 'm1');
    await done(p);
    ok('4つ', (await names(p)) === 4, await names(p));
    ok('一度だけ', (await p.evaluate(() => calls.length)) === 1);
    ok('向きが頼みになる', await p.evaluate(() => /darker/.test(calls[0])));
    ok('案が来たら中央', (await p.textContent('#magnet .me')) === '' && (await p.isDisabled('#pull .keep')));
    await shot(p, 'm2');
    const m = await me(p);
    const t = await tag(p, 0);
    await p.mouse.move(...m);
    await p.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await p.mouse.move(m[0] + ((t[0] - m[0]) * 0.6 * i) / 12, m[1] + ((t[1] - m[1]) * 0.6 * i) / 12);
      await W(p, 40);
    }
    await W(p, 200);
    ok('途中は toward', /toward 0\.\d+ \(/.test(await line(p)), await line(p));
    ok('文字は同じ', (await code(p)) === c0);
    await shot(p, 'm3');
    await p.mouse.up();
    await W(p, 900);
    ok('鳴り始める', await p.evaluate(() => document.body.classList.contains('on')));
    console.log(await msg(p));
    await p.click('#to-score');
    await W(p, 500);
    ok('譜面でも Keep', await p.isVisible('#pull .keep'));
    await shot(p, 'm4');
    await p.click('#pull .keep');
    const c1 = await code(p);
    ok('途中で Keep', /toward/.test(c1) && c1 !== c0);
    ok('帯が消える', await p.isHidden('#pull'));
    await p.click('#to-magnet');
    await W(p, 400);
    ok('前の形が残る', await p.$$eval('#magnet .tag', l => l.some(x => /前の形/.test(x.textContent))));
    await shot(p, 'm5');
    await p.locator('#magnet .tag', { hasText: '前の形' }).click();
    await glide(p, '100');
    await p.click('#pull .keep');
    ok('前の形で元通り', (await code(p)) === c0, await code(p));
    await p.keyboard.press('Control+z');
    await W(p, 300);
    ok('磁石のまま取り消し', /toward/.test(await code(p)) && /toward/.test(await line(p)));
    await p.keyboard.press('Control+z');
    await W(p, 300);
    ok('もう一度取り消し', (await code(p)) === c0);
    await p.locator('#magnet .tag').first().click();
    await glide(p, '100');
    ok(
      '100% は案そのもの',
      !/toward/.test(await line(p)) && (await p.textContent('#magnet .me')) === '100',
      await line(p),
    );
    await shot(p, 'm6');
    await p.keyboard.press('Escape');
    await glide(p, '');
    ok('Esc で中央', (await p.isDisabled('#pull .keep')) && (await code(p)) === c0);
    await p.keyboard.press('Escape');
    ok('もう一度で譜面', await p.isVisible('#score'));
  },
  part: async () => {
    const p = await openMagnet(1280, 860, 'dark');
    await p.click('#more');
    await p.click('#examples button:has-text("Two-step")');
    await W(p, 200);
    const c0 = await code(p);
    const at = c0.indexOf('\norgans');
    await p.evaluate(i => {
      const c = document.querySelector('#code');
      c.focus();
      c.setSelectionRange(i, i);
    }, at);
    await p.keyboard.type('\n# a small bell answer');
    await p.keyboard.press('Control+k');
    await W(p, 100);
    await done(p);
    ok('注釈の注文', await p.evaluate(() => /asks for this: "a small bell answer"/.test(calls[0])));
    ok('案が並ぶ', (await names(p)) >= 3, await names(p));
    await shot(p, 'm7');
    await p.keyboard.press('Tab');
    await p.locator('#magnet .tag').first().click();
    await W(p, 450);
    await shot(p, 'm8');
    await glide(p, '100');
    await p.click('#pull .keep');
    const c = await code(p);
    ok(
      '注釈の下に入る',
      /# a small bell answer\n\w+:/.test(c),
      c.slice(c.indexOf('# a small') - 80, c.indexOf('# a small') + 300) + '\n...' + (c === c0),
    );
    await W(p, 300);
    ok('新しいトラックが選ばれる', (await p.$eval('#magnet .tabs [aria-pressed=true]', b => b.textContent)) !== 'Part');
    await shot(p, 'm9');
  },
  small: async () => {
    const p = await openMagnet(390, 800, 'light');
    await shot(p, 'ma');
    await p.click('li[data-name="bass"] .spark');
    await p.click('#magnet .side.up');
    await W(p, 400);
    await p.click('#magnet .seek');
    await done(p);
    ok('390 4つ', (await names(p)) === 4);
    await p.locator('#magnet .tag').nth(1).click();
    await W(p, 500);
    ok('390 はみ出し0', (await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)) === 0);
    await shot(p, 'mb');
    await p.click('#to-score');
    await W(p, 300);
    await shot(p, 'mc');
  },
  err: async () => {
    const p = await openMagnet(900, 800, 'light', 'deny');
    await p.click('li[data-name="kick"] .spark');
    await p.click('#magnet .side.up');
    await W(p, 400);
    await p.click('#magnet .seek');
    await W(p, 300);
    ok('断られたら譜面へ', (await p.isVisible('#score')) && (await p.isHidden('#views')));
    const q = await openMagnet(900, 800, 'light', 'limit');
    await q.click('#to-magnet');
    await W(q, 200);
    await q.click('#magnet .side.up');
    await W(q, 400);
    await q.click('#magnet .seek');
    await W(q, 300);
    ok('上限の知らせ', /上限/.test(await msg(q)), await msg(q));
    ok('自動で繰り返さない', (await q.evaluate(() => calls.length)) === 1);
    const r = await openMagnet(1024, 700, 'light');
    await r.click('#to-magnet');
    await W(r, 200);
    await r.click('#magnet .side.right');
    await W(r, 400);
    await r.click('#magnet .seek');
    await W(r, 400);
    await r.click('#magnet .seek');
    await W(r, 200);
    ok('もう一度で止まる', /止め/.test(await msg(r)), await msg(r));
    await shot(r, 'md');
  },
};
await runJobs(jobs);
