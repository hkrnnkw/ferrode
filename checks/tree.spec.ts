// ファイルの木とタブ
import type { Page } from '@playwright/test';
import { apply, check, code, DUE, example, fits, msg, selected, shot, test, W } from './kit.ts';

/** 木に並ぶ場所。! は誤り、* は未反映、~ は曲が使っていない */
const rows = (p: Page) =>
  p.$$eval('#tree li', l =>
    l
      .map(x => {
        const on = (c: string, mark: string) => (x.classList.contains(c) ? mark : '');
        return x.dataset.path + on('bad', '!') + on('due', '*') + on('idle', '~');
      })
      .join(' '),
  );
const tabs = (p: Page) => p.$$eval('#tabs .tab', l => l.map(x => x.dataset.path).join(' '));
/** s の終わりにカーソルを置く */
const caret = (p: Page, s: string) =>
  code(p).evaluate((c: HTMLTextAreaElement, s) => {
    c.focus();
    const i = c.value.indexOf(s) + s.length;
    c.setSelectionRange(i, i);
  }, s);
const row = (p: Page, s: string) => p.locator(`#tree li[data-path="${s}"]`);
const tree = (p: Page) => p.locator('#tree');
const toMain = (p: Page) => p.click('#tabs .tab[data-path="main"] .name');
const end = (p: Page) => p.keyboard.press('Control+End');
const OLD =
  '# mine\ntempo 100\n\nfn half(x) = x*0.5\n# soft\nsynth wob(rate=3) = saw(freq) | half | amp(perc)\n\nkick: x x | bd\nmel: 0 2 | wob\n';
/** 前の版が残した保存(ferrode.code)を置いておく */
const before = async (p: Page) => {
  await p.addInitScript(o => {
    if (!localStorage.length) localStorage.setItem('ferrode.code', o);
  }, OLD);
};

test('移す・直す・名前を変える・消す・戻す', async ({ open }) => {
  const p = await open(1280, 860, 'light', { before });
  const mute = p.locator('li[data-name="kick"] .mute');
  await check(code(p), '前の保存を引き継ぐ').toHaveValue(OLD);
  await check.poll(() => rows(p), '木に main').toBe('main');
  await check(p.locator('#out'), '移すボタンは隠れている').toBeHidden();
  await caret(p, 'synth wob');
  await W(p);
  await shot(p, 'g0');
  await p.click('#out');
  await check.poll(() => rows(p), '移した').toBe('main synths synths/wob');
  await check(code(p), 'import が入る').toHaveValue(/tempo 100\n\nimport synths\/wob\n\nkick/);
  await check(apply(p), 'そのまま反映').not.toHaveClass(DUE);
  await check(msg(p), '知らせ').toHaveText(/synths\/wob へ移しました/);
  await p.click('#play');
  await W(p, 300);
  await row(p, 'synths/wob').click();
  await check(code(p), '開く').toHaveValue(/^fn half[^]*# soft\nsynth wob/);
  await check.poll(() => tabs(p), 'タブ').toBe('main synths/wob');
  await W(p);
  await end(p);
  await p.keyboard.type('synth zap = sin(freq)', { delay: 5 });
  await check.poll(() => rows(p), '未反映の印').toMatch(/wob\*/);
  await check(apply(p), '未反映の印').toHaveClass(DUE);
  await W(p, 500);
  await p.keyboard.press('Control+z');
  await W(p, 60);
  const t1 = await code(p).inputValue();
  check(/synth zap =\s*(sin\(freq\))?$/.test(t1) || !/zap/.test(t1), `取り消しは語ごと: ${t1}`).toBe(true);
  for (let i = 0; i < 6; i++) await p.keyboard.press('Control+z');
  await W(p);
  await check(code(p), 'このファイルだけ戻る').not.toHaveValue(/zap/);
  await check(code(p), 'このファイルだけ戻る').toHaveValue(/synth wob/);
  await check(apply(p), '印も消える').not.toHaveClass(DUE);

  await test.step('別のファイルを開いたまま画面を操作する', async () => {
    await mute.click();
    await W(p);
    await check(code(p), '開いたまま消音').toHaveValue(/synth wob/);
    await toMain(p);
    await check(code(p), 'main に入る').toHaveValue(/^-kick/m);
    await mute.click();
    await check(code(p), '戻る').toHaveValue(/^kick/m);
    await W(p);
    await p.locator('#play').focus();
    await p.keyboard.press('Control+z');
    await check(code(p), '外で Ctrl+Z').toHaveValue(/^-kick/m);
    await mute.click();
    await W(p);
  });

  await test.step('名前の変更', async () => {
    await row(p, 'synths/wob').focus();
    await p.keyboard.press('F2');
    await check.poll(() => selected(p), '名前だけ選ばれる').toBe('wob');
    await p.keyboard.type('lead');
    await p.keyboard.press('Enter');
    await check.poll(() => rows(p), '変わる').toBe('main synths synths/lead');
    await check(code(p), 'import も').toHaveValue(/import synths\/lead/);
    await check(apply(p), '反映済み').not.toHaveClass(DUE);
    await check.poll(() => tabs(p), 'タブも').toBe('main synths/lead');
    await row(p, 'synths').hover();
    await row(p, 'synths').locator('.ren').click();
    await W(p, 50);
    await p.keyboard.type('voices');
    await p.keyboard.press('Enter');
    await check.poll(() => rows(p), 'フォルダの名前').toBe('main voices voices/lead');
    await check(code(p), 'フォルダの名前').toHaveValue(/import voices\/lead/);
  });

  await test.step('新しいファイル', async () => {
    await p.locator('#tree .bar .new').first().click();
    await W(p, 50);
    await p.keyboard.type('/fx/dirt');
    await p.keyboard.press('Enter');
    await check.poll(() => rows(p), '作る').toMatch(/fx\/dirt~/);
    await check(code(p), '空の案内').toHaveAttribute('placeholder', /import/);
    await W(p);
    await shot(p, 'g1');
    await p.keyboard.type('fx dirt(k=2) = in | drive(k)');
    await p.keyboard.press('Escape');
    await W(p, 450);
    await check(apply(p), 'まだ関係ない').not.toHaveClass(DUE);
    await toMain(p);
    await end(p);
    await p.keyboard.type('bas: 0 | wob | dir');
    await check(p.locator('#offers'), '候補に出る').toHaveText(/dirt.*import fx\/dirt/);
    await W(p, 200);
    await shot(p, 'g2');
    await p.keyboard.press('Enter');
    await check(code(p), 'import も入る').toHaveValue(/import voices\/lead\nimport fx\/dirt/);
    await check(code(p), 'import も入る').toHaveValue(/wob \| dirt/);
    await p.keyboard.press('Control+Enter');
    await check(p.locator('#lanes li[data-name="bas"]'), '鳴る').toHaveCount(1);
    await check.poll(() => rows(p), '鳴る').not.toMatch(/fx\/dirt~/);
  });

  await test.step('誤り', async () => {
    await row(p, 'fx/dirt').click();
    await end(p);
    await p.keyboard.type(' | nope');
    await p.keyboard.press('Escape');
    await check.poll(() => rows(p), '誤りの印').toMatch(/fx\/dirt!/);
    await W(p, 1600);
    await p.keyboard.press('Control+Shift+Enter');
    await W(p);
    await toMain(p);
    await p.keyboard.press('Control+Shift+Enter');
    await check(msg(p), '場所つきの知らせ').toHaveText(/fx\/dirt:1/);
    await shot(p, 'g3');
    await p.click('#msg button');
    await check(code(p), '押すと開く').toHaveValue(/nope/);
    await p.keyboard.press('Control+z');
    await W(p, 60);
    for (let i = 0; i < 4 && /nope|\| $/.test(await code(p).inputValue()); i++) await p.keyboard.press('Control+z');
    await p.keyboard.press('Control+Shift+Enter');
    await check.poll(() => rows(p), '直る').not.toMatch(/!/);
  });

  await test.step('Ctrl+クリックで定義へ', async () => {
    await toMain(p);
    const [x, y] = await p.evaluate(() => {
      const n = document.querySelector('#paint')?.firstChild as Text;
      const i = n.data.lastIndexOf('wob') + 1;
      const g = document.createRange();
      g.setStart(n, i);
      g.setEnd(n, i + 1);
      const q = g.getBoundingClientRect();
      return [q.x + 3, q.y + q.height / 2];
    });
    await p.keyboard.down('Control');
    await p.mouse.click(x, y);
    await p.keyboard.up('Control');
    await check(code(p), '定義へ').toHaveValue(/synth wob/);
    await check.poll(() => selected(p), '定義へ').toBe('wob');
  });

  await test.step('削除と取り消し', async () => {
    await row(p, 'fx/dirt').hover();
    await row(p, 'fx/dirt').locator('.del').click();
    await check.poll(() => rows(p), '消えてフォルダは残る').toMatch(/(^| )fx( |$)/);
    await check.poll(() => rows(p), '消えてフォルダは残る').not.toMatch(/dirt/);
    await check(apply(p), 'Apply 待ち').toHaveClass(DUE);
    await p.click('#msg .undo');
    await check.poll(() => rows(p), '戻る').toMatch(/fx\/dirt/);
    await check(apply(p), '戻る').not.toHaveClass(DUE);
  });

  await test.step('開き直す', async () => {
    const all = await rows(p);
    await row(p, 'voices').click();
    await W(p);
    await p.reload();
    await W(p, 600);
    await check.poll(() => rows(p), '覚えている').toBe(all);
    await check.poll(() => tabs(p), 'タブも').toMatch(/voices\/lead/);
    await check.poll(() => rows(p), '鳴らせる').not.toMatch(/!/);
    await p.keyboard.press('Control+b');
    await check(tree(p), 'Ctrl+B で閉じる').toBeHidden();
    await shot(p, 'g4');
    await p.keyboard.press('Control+b');
    await check(tree(p), '開く').toBeVisible();
  });
});

test('ファイルに分かれた曲例を開く', async ({ open }) => {
  const p = await open(1280, 860, 'dark', { before });
  await example(p, 'Dub kit');
  await check.poll(() => rows(p), '曲例のファイル').toBe('main dub dub/drums dub/space dub/tones');
  await check.poll(() => rows(p), '誤りなし').not.toMatch(/!/);
  await W(p, 200);
  await p.click('#play');
  await row(p, 'dub/tones').click();
  await W(p, 1500);
  await shot(p, 'g5');
  await end(p);
  await p.keyboard.type('# mine');
  await example(p, 'Dub kit');
  await check.poll(() => rows(p), '手を加えたものは残す').toMatch(/kept\/dub\/tones/);
  await check(msg(p), '手を加えたものは残す').toHaveText(/kept\/dub/);
  await W(p, 200);
  await p.keyboard.press('Control+Shift+Enter');
  await W(p);
  await check.poll(() => rows(p), '誤りは出ない').not.toMatch(/!/);
  await p.locator('#play').focus();
  await p.keyboard.press('Control+z');
  await W(p);
  await check(code(p), 'main は戻せる').toHaveValue(/import dub|kick/);
});

test('狭い画面では、選ぶと木が閉じる', async ({ open }) => {
  const p = await open(390, 800, 'light', { before });
  await check(tree(p), '木は閉じている').toBeHidden();
  await p.click('#tabs .fold');
  await W(p);
  await p.locator('#tree .bar .new').first().click();
  await p.keyboard.type('fn/x');
  await p.keyboard.press('Enter');
  await check(tree(p), '作ると閉じる').toBeHidden();
  await check.poll(() => tabs(p), '作ると閉じる').toBe('main fn/x');
  await W(p);
  await p.keyboard.type('fn x(a) = a*2');
  await p.click('#tabs .fold');
  await W(p, 200);
  await shot(p, 'g6');
  await fits(p);
  await row(p, 'main').click();
  await check(tree(p), '選ぶと閉じる').toBeHidden();
  await check(code(p), '選ぶと閉じる').toHaveValue(OLD);
  await shot(p, 'g7');
});
