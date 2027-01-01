// 磁石の画面: ほかのファイルを開いたまま使う
import { code, msg, ok, runJobs, shot, W } from './kit.mjs';
import { done, line, names, openMagnet } from './magnet.mjs';
const jobs = {
  files: async () => {
    const p = await openMagnet(1280, 860, 'light');
    p.setDefaultTimeout(5000);
    await p.click('#more');
    await p.click('#examples button:has-text("Dub kit")');
    await W(p, 200);
    await p.click('#tree li[data-path="dub/tones"]');
    await W(p, 150);
    await p.click('li[data-name="chord"] .spark');
    await W(p, 300);
    ok('磁石へ', await p.isVisible('#magnet'));
    ok('木は隠れる', !(await p.isVisible('#tree')));
    await p.click('#magnet .side.left');
    await W(p, 500);
    ok('引ける', /tilt -0/.test(await line(p)), await line(p));
    ok(
      '円に音がある',
      await p.evaluate(() => !/no file/i.test(document.querySelector('#msg').textContent)),
      await msg(p),
    );
    await shot(p, 'k1');
    await p.click('#magnet .seek');
    await W(p, 300);
    const q = await p.evaluate(() => calls[0]);
    ok('依頼に取り込んだファイル', /<files>[^]*--- dub\/drums[^]*synth thud[^]*--- dub\/tones[^]*synth slab/.test(q));
    await done(p);
    console.log('takes', await names(p));
    await p.click('#pull .keep');
    await W(p, 300);
    await p.click('#to-score');
    await W(p, 200);
    ok('開いていたファイルのまま', /fn wide/.test(await code(p)));
    await p.click('#tabs .tab[data-path="main"] .name');
    await W(p);
    ok('main に入る', /tilt -0/.test(await code(p)), await code(p));
    await p.keyboard.press('Control+z');
    await W(p, 100);
    ok('取り消せる', !/tilt/.test(await code(p)));
    await p.keyboard.press('Control+Enter');
    await p.click('li[data-name="kick"] .chop');
    await W(p, 200);
    await shot(p, 'k2');
  },
};
await runJobs(jobs);
