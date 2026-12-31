import { PORT, OUT } from './env.mjs';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/')('playwright');
const S = OUT;
const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok ' : 'NG ', n, c ? '' : x);
};
const mk = async (w, h, c, old) => {
  const p = await (await b.newContext({ viewport: { width: w, height: h }, colorScheme: c })).newPage();
  p.setDefaultTimeout(4000);
  p.on('pageerror', e => {
    bad++;
    console.log('ERR', e.message, e.stack.slice(0, 400));
  });
  if (old)
    await p.addInitScript(o => {
      if (!localStorage.length) localStorage.setItem('ferrode.code', o);
    }, old);
  await p.goto(`http://localhost:${PORT}/`);
  await p.waitForTimeout(500);
  return p;
};
const code = p => p.inputValue('#code');
const msg = p => p.textContent('#msg');
const W = (p, t = 120) => p.waitForTimeout(t);
const rows = p =>
  p.$$eval('#tree li', l =>
    l
      .map(
        x =>
          x.dataset.path +
          (x.classList.contains('bad') ? '!' : '') +
          (x.classList.contains('due') ? '*' : '') +
          (x.classList.contains('idle') ? '~' : ''),
      )
      .join(' '),
  );
const tabs = p => p.$$eval('#tabs .tab', l => l.map(x => x.dataset.path).join(' '));
const due = p => p.evaluate(() => document.querySelector('#apply').classList.contains('due'));
const caret = (p, s) =>
  p.evaluate(s => {
    const c = document.querySelector('#code');
    c.focus();
    const i = c.value.indexOf(s) + s.length;
    c.setSelectionRange(i, i);
  }, s);
const row = (p, s) => p.locator(`#tree li[data-path="${s}"]`);
const end = p => p.keyboard.press('Control+End');
const OLD =
  '# mine\ntempo 100\n\nfn half(x) = x*0.5\n# soft\nsynth wob(rate=3) = saw(freq) | half | amp(perc)\n\nkick: x x | bd\nmel: 0 2 | wob\n';
const jobs = {
  main: async () => {
    const p = await mk(1280, 860, 'light', OLD);
    ok('前の保存を引き継ぐ', (await code(p)) === OLD);
    ok('木に main', (await rows(p)) === 'main', await rows(p));
    ok('移すボタンは隠れている', !(await p.isVisible('#out')));
    await caret(p, 'synth wob');
    await W(p);
    await p.screenshot({ path: S + 'g0.png' });
    await p.click('#out');
    await W(p);
    ok('移した', (await rows(p)) === 'main synths synths/wob', await rows(p));
    ok('import が入る', /tempo 100\n\nimport synths\/wob\n\nkick/.test(await code(p)), await code(p));
    ok('そのまま反映', !(await due(p)));
    ok('知らせ', /synths\/wob へ移しました/.test(await msg(p)), await msg(p));
    await p.click('#play');
    await W(p, 300);
    await row(p, 'synths/wob').click();
    await W(p);
    ok('開く', /^fn half[^]*# soft\nsynth wob/.test(await code(p)), await code(p));
    ok('タブ', (await tabs(p)) === 'main synths/wob');
    await end(p);
    await p.keyboard.type('synth zap = sin(freq)', { delay: 5 });
    await W(p, 500);
    ok('未反映の印', /wob\*/.test(await rows(p)) && (await due(p)), await rows(p));
    await p.keyboard.press('Control+z');
    await W(p, 60);
    const t1 = await code(p);
    ok('取り消しは語ごと', /synth zap =\s*(sin\(freq\))?$/.test(t1) || !/zap/.test(t1), t1);
    for (let i = 0; i < 6; i++) await p.keyboard.press('Control+z');
    await W(p);
    ok('このファイルだけ戻る', !/zap/.test(await code(p)) && /synth wob/.test(await code(p)));
    ok('印も消える', !(await due(p)));
    // 別ファイルを開いたまま画面の操作
    await p.click('li[data-name="kick"] .mute');
    await W(p);
    ok('開いたまま消音', /synth wob/.test(await code(p)));
    await p.click('#tabs .tab[data-path="main"] .name');
    await W(p);
    ok('main に入る', /^-kick/m.test(await code(p)));
    await p.click('li[data-name="kick"] .mute');
    await W(p);
    ok('戻る', /^kick/m.test(await code(p)));
    await p.locator('#play').focus();
    await p.keyboard.press('Control+z');
    await W(p);
    ok('外で Ctrl+Z', /^-kick/m.test(await code(p)));
    await p.click('li[data-name="kick"] .mute');
    await W(p);
    // 名前の変更
    await row(p, 'synths/wob').focus();
    await p.keyboard.press('F2');
    await W(p, 50);
    ok(
      '名前だけ選ばれる',
      (await p.evaluate(() => {
        const i = document.activeElement;
        return i.value.slice(i.selectionStart, i.selectionEnd);
      })) === 'wob',
    );
    await p.keyboard.type('lead');
    await p.keyboard.press('Enter');
    await W(p);
    ok('変わる', (await rows(p)) === 'main synths synths/lead', await rows(p));
    ok('import も', /import synths\/lead/.test(await code(p)));
    ok('反映済み', !(await due(p)));
    ok('タブも', (await tabs(p)) === 'main synths/lead');
    await row(p, 'synths').hover();
    await row(p, 'synths').locator('.ren').click();
    await W(p, 50);
    await p.keyboard.type('voices');
    await p.keyboard.press('Enter');
    await W(p);
    ok(
      'フォルダの名前',
      (await rows(p)) === 'main voices voices/lead' && /import voices\/lead/.test(await code(p)),
      await rows(p),
    );
    // 新しいファイル
    await p.click('#tree .bar .new >> nth=0');
    await W(p, 50);
    await p.keyboard.type('/fx/dirt');
    await p.keyboard.press('Enter');
    await W(p);
    ok('作る', /fx\/dirt~/.test(await rows(p)), await rows(p));
    ok('空の案内', /import/.test(await p.getAttribute('#code', 'placeholder')));
    await p.screenshot({ path: S + 'g1.png' });
    await p.keyboard.type('fx dirt(k=2) = in | drive(k)');
    await p.keyboard.press('Escape');
    await W(p, 450);
    ok('まだ関係ない', !(await due(p)));
    await p.click('#tabs .tab[data-path="main"] .name');
    await end(p);
    await p.keyboard.type('bas: 0 | wob | dir');
    await W(p, 200);
    ok('候補に出る', /dirt.*import fx\/dirt/.test(await p.textContent('#offers')), await p.textContent('#offers'));
    await p.screenshot({ path: S + 'g2.png' });
    await p.keyboard.press('Enter');
    await W(p);
    ok(
      'import も入る',
      /import voices\/lead\nimport fx\/dirt/.test(await code(p)) && /wob \| dirt/.test(await code(p)),
      await code(p),
    );
    await p.keyboard.press('Control+Enter');
    await W(p);
    ok(
      '鳴る',
      (await p.$$eval('#lanes li[data-name]', l => l.map(x => x.dataset.name))).includes('bas') &&
        !/fx\/dirt~/.test(await rows(p)),
    );
    // 誤り
    await row(p, 'fx/dirt').click();
    await end(p);
    await p.keyboard.type(' | nope');
    await p.keyboard.press('Escape');
    await W(p, 1600);
    ok('誤りの印', /fx\/dirt!/.test(await rows(p)), await rows(p));
    await p.keyboard.press('Control+Shift+Enter');
    await W(p);
    await p.click('#tabs .tab[data-path="main"] .name');
    await p.keyboard.press('Control+Shift+Enter');
    await W(p);
    ok('場所つきの知らせ', /fx\/dirt:1/.test(await msg(p)), await msg(p));
    await p.screenshot({ path: S + 'g3.png' });
    await p.click('#msg button');
    await W(p);
    ok('押すと開く', /nope/.test(await code(p)));
    await p.keyboard.press('Control+z');
    await W(p, 60);
    for (let i = 0; i < 4 && /nope|\| $/.test(await code(p)); i++) await p.keyboard.press('Control+z');
    await p.keyboard.press('Control+Shift+Enter');
    await W(p);
    ok('直る', !/!/.test(await rows(p)), (await rows(p)) + (await code(p)));
    // Ctrl+クリック
    await p.click('#tabs .tab[data-path="main"] .name');
    const r = await p.evaluate(() => {
      const n = document.querySelector('#paint').firstChild;
      const i = n.data.lastIndexOf('wob') + 1;
      const g = document.createRange();
      g.setStart(n, i);
      g.setEnd(n, i + 1);
      const q = g.getBoundingClientRect();
      return [q.x + 3, q.y + q.height / 2];
    });
    await p.keyboard.down('Control');
    await p.mouse.click(...r);
    await p.keyboard.up('Control');
    await W(p);
    ok(
      '定義へ',
      /synth wob/.test(await code(p)) &&
        (await p.evaluate(() => {
          const c = document.querySelector('#code');
          return c.value.slice(c.selectionStart, c.selectionEnd);
        })) === 'wob',
    );
    // 削除と取り消し
    await row(p, 'fx/dirt').hover();
    await row(p, 'fx/dirt').locator('.del').click();
    await W(p);
    ok('消えてフォルダは残る', / fx /.test(' ' + (await rows(p)) + ' ') && !/dirt/.test(await rows(p)), await rows(p));
    ok('Apply 待ち', await due(p));
    await p.click('#msg .undo');
    await W(p);
    ok('戻る', /fx\/dirt/.test(await rows(p)) && !(await due(p)), await rows(p));
    // 再読み込み
    const all = await rows(p);
    await p.click('#tree li[data-path="voices"]');
    await W(p);
    await p.reload();
    await W(p, 600);
    ok('覚えている', (await rows(p)) === all, await rows(p));
    ok('タブも', /voices\/lead/.test(await tabs(p)), await tabs(p));
    ok('鳴らせる', !/!/.test(await rows(p)));
    await p.keyboard.press('Control+b');
    await W(p);
    ok('Ctrl+B で閉じる', !(await p.isVisible('#tree')));
    await p.screenshot({ path: S + 'g4.png' });
    await p.keyboard.press('Control+b');
    await W(p);
    ok('開く', await p.isVisible('#tree'));
  },
  ex: async () => {
    const p = await mk(1280, 860, 'dark', OLD);
    const pick = async n => {
      await p.click('#more');
      await p.click(`#examples button:has-text("${n}")`);
      await W(p, 200);
    };
    await pick('Dub kit');
    ok('曲例のファイル', (await rows(p)) === 'main dub dub/drums dub/space dub/tones', await rows(p));
    ok('誤りなし', !/!/.test(await rows(p)));
    await p.click('#play');
    await p.click('#tree li[data-path="dub/tones"]');
    await W(p, 1500);
    await p.screenshot({ path: S + 'g5.png' });
    await end(p);
    await p.keyboard.type('# mine');
    await pick('Dub kit');
    ok(
      '手を加えたものは残す',
      /kept\/dub\/tones/.test(await rows(p)) && /kept\/dub/.test(await msg(p)),
      (await rows(p)) + (await msg(p)),
    );
    await p.keyboard.press('Control+Shift+Enter');
    await W(p);
    ok('誤りは出ない', !/!/.test(await rows(p)), await msg(p));
    await p.locator('#play').focus();
    await p.keyboard.press('Control+z');
    await W(p);
    ok('main は戻せる', /import dub|kick/.test(await code(p)));
  },
  small: async () => {
    const p = await mk(390, 800, 'light', OLD);
    ok('木は閉じている', !(await p.isVisible('#tree')));
    await p.click('#tabs .fold');
    await W(p);
    await p.click('#tree .bar .new >> nth=0');
    await p.keyboard.type('fn/x');
    await p.keyboard.press('Enter');
    await W(p);
    ok('作ると閉じる', !(await p.isVisible('#tree')) && (await tabs(p)) === 'main fn/x');
    await p.keyboard.type('fn x(a) = a*2');
    await p.click('#tabs .fold');
    await W(p, 200);
    await p.screenshot({ path: S + 'g6.png' });
    ok('はみ出し0', (await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)) === 0);
    await p.click('#tree li[data-path="main"]');
    await W(p);
    ok('選ぶと閉じる', !(await p.isVisible('#tree')) && (await code(p)) === OLD);
    await p.screenshot({ path: S + 'g7.png' });
  },
};
const only = process.argv[2];
await Promise.all(
  Object.entries(jobs)
    .filter(([k]) => !only || k === only)
    .map(([k, f]) =>
      f().catch(e => {
        bad++;
        console.log('FAIL', k, e.message.slice(0, 400));
      }),
    ),
);
console.log('bad', bad);
await b.close();
