// ファイルの木とタブ
import type { Page } from '@playwright/test';
import {
  getApply,
  check,
  getCode,
  DUE,
  openExample,
  checkFit,
  getMsg,
  getSelected,
  takeShot,
  test,
  wait,
} from './kit.ts';

/** 木に並ぶ場所。! は誤り、* は未反映、~ は曲が使っていない */
const listRows = (p: Page) =>
  p.$$eval('#tree li', l =>
    l
      .map(x => {
        const markIf = (c: string, mark: string) => (x.classList.contains(c) ? mark : '');
        return x.dataset.path + markIf('bad', '!') + markIf('due', '*') + markIf('idle', '~');
      })
      .join(' '),
  );
const listTabs = (p: Page) => p.$$eval('#tabs .tab', l => l.map(x => x.dataset.path).join(' '));
/** s の終わりにカーソルを置く */
const moveCaret = (p: Page, s: string) =>
  getCode(p).evaluate((c: HTMLTextAreaElement, s) => {
    c.focus();
    const i = c.value.indexOf(s) + s.length;
    c.setSelectionRange(i, i);
  }, s);
const getRow = (p: Page, s: string) => p.locator(`#tree li[data-path="${s}"]`);
const getTree = (p: Page) => p.locator('#tree');
const toMain = (p: Page) => p.click('#tabs .tab[data-path="main"] .name');
const pressEnd = (p: Page) => p.keyboard.press('Control+End');
const OLD =
  '# mine\ntempo 100\n\nfn half(x) = x*0.5\n# soft\nsynth wob(rate=3) = saw(freq) | half | amp(perc)\n\nkick: x x | bd\nmel: 0 2 | wob\n';
/** 前の版が残した保存(ferrode.code)を置いておく */
const prepare = async (p: Page) => {
  await p.addInitScript(o => {
    if (!localStorage.length) localStorage.setItem('ferrode.code', o);
  }, OLD);
};

test('移す・直す・名前を変える・消す・戻す', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare });
  const mute = p.locator('li[data-name="kick"] .mute');
  await check(getCode(p), '前の保存を引き継ぐ').toHaveValue(OLD);
  await check.poll(() => listRows(p), '木に main').toBe('main');
  await check(p.locator('#out'), '移すボタンは隠れている').toBeHidden();
  await moveCaret(p, 'synth wob');
  await wait(p);
  await takeShot(p, 'g0');
  await p.click('#out');
  await check.poll(() => listRows(p), '移した').toBe('main synths synths/wob');
  await check(getCode(p), 'import が入る').toHaveValue(/tempo 100\n\nimport synths\/wob\n\nkick/);
  await check(getApply(p), 'そのまま反映').not.toHaveClass(DUE);
  await check(getMsg(p), '知らせ').toHaveText(/synths\/wob へ移しました/);
  await p.click('#play');
  await wait(p, 300);
  await getRow(p, 'synths/wob').click();
  await check(getCode(p), '開く').toHaveValue(/^fn half[^]*# soft\nsynth wob/);
  await check.poll(() => listTabs(p), 'タブ').toBe('main synths/wob');
  await wait(p);
  await pressEnd(p);
  await p.keyboard.type('synth zap = sine(freq)', { delay: 5 });
  await check.poll(() => listRows(p), '未反映の印').toMatch(/wob\*/);
  await check(getApply(p), '未反映の印').toHaveClass(DUE);
  await wait(p, 500);
  await p.keyboard.press('Control+z');
  await wait(p, 60);
  const t1 = await getCode(p).inputValue();
  check(/synth zap =\s*(sine\(freq\))?$/.test(t1) || !/zap/.test(t1), `取り消しは語ごと: ${t1}`).toBe(true);
  for (let i = 0; i < 6; i++) await p.keyboard.press('Control+z');
  await wait(p);
  await check(getCode(p), 'このファイルだけ戻る').not.toHaveValue(/zap/);
  await check(getCode(p), 'このファイルだけ戻る').toHaveValue(/synth wob/);
  await check(getApply(p), '印も消える').not.toHaveClass(DUE);

  await test.step('別のファイルを開いたまま画面を操作する', async () => {
    await mute.click();
    await wait(p);
    await check(getCode(p), '開いたまま消音').toHaveValue(/synth wob/);
    await toMain(p);
    await check(getCode(p), 'main に入る').toHaveValue(/^-kick/m);
    await mute.click();
    await check(getCode(p), '戻る').toHaveValue(/^kick/m);
    await wait(p);
    await p.locator('#play').focus();
    await p.keyboard.press('Control+z');
    await check(getCode(p), '外で Ctrl+Z').toHaveValue(/^-kick/m);
    await mute.click();
    await wait(p);
  });

  await test.step('名前の変更', async () => {
    await getRow(p, 'synths/wob').focus();
    await p.keyboard.press('F2');
    await check.poll(() => getSelected(p), '名前だけ選ばれる').toBe('wob');
    await p.keyboard.type('lead');
    await p.keyboard.press('Enter');
    await check.poll(() => listRows(p), '変わる').toBe('main synths synths/lead');
    await check(getCode(p), 'import も').toHaveValue(/import synths\/lead/);
    await check(getApply(p), '反映済み').not.toHaveClass(DUE);
    await check.poll(() => listTabs(p), 'タブも').toBe('main synths/lead');
    await getRow(p, 'synths').hover();
    await getRow(p, 'synths').locator('.ren').click();
    await wait(p, 50);
    await p.keyboard.type('voices');
    await p.keyboard.press('Enter');
    await check.poll(() => listRows(p), 'フォルダの名前').toBe('main voices voices/lead');
    await check(getCode(p), 'フォルダの名前').toHaveValue(/import voices\/lead/);
  });

  await test.step('新しいファイル', async () => {
    await p.locator('#tree .bar .new').first().click();
    await wait(p, 50);
    await p.keyboard.type('/fx/dirt');
    await p.keyboard.press('Enter');
    await check.poll(() => listRows(p), '作る').toMatch(/fx\/dirt~/);
    await check(getCode(p), '空の案内').toHaveAttribute('placeholder', /import/);
    await wait(p);
    await takeShot(p, 'g1');
    await p.keyboard.type('fx dirt(k=2) = in | drive(k)');
    await p.keyboard.press('Escape');
    await wait(p, 450);
    await check(getApply(p), 'まだ関係ない').not.toHaveClass(DUE);
    await toMain(p);
    await pressEnd(p);
    await p.keyboard.type('bas: 0 | wob | dir');
    await check(p.locator('#offers'), '候補に出る').toHaveText(/dirt.*import fx\/dirt/);
    await wait(p, 200);
    await takeShot(p, 'g2');
    await p.keyboard.press('Enter');
    await check(getCode(p), 'import も入る').toHaveValue(/import voices\/lead\nimport fx\/dirt/);
    await check(getCode(p), 'import も入る').toHaveValue(/wob \| dirt/);
    await p.keyboard.press('Control+Enter');
    await check(p.locator('#lanes li[data-name="bas"]'), '鳴る').toHaveCount(1);
    await check.poll(() => listRows(p), '鳴る').not.toMatch(/fx\/dirt~/);
  });

  await test.step('誤り', async () => {
    await getRow(p, 'fx/dirt').click();
    await pressEnd(p);
    await p.keyboard.type(' | nope');
    await p.keyboard.press('Escape');
    await check.poll(() => listRows(p), '誤りの印').toMatch(/fx\/dirt!/);
    await wait(p, 1600);
    await p.keyboard.press('Control+Shift+Enter');
    await wait(p);
    await toMain(p);
    await p.keyboard.press('Control+Shift+Enter');
    await check(getMsg(p), '場所つきの知らせ').toHaveText(/fx\/dirt:1/);
    await takeShot(p, 'g3');
    await p.click('#msg button');
    await check(getCode(p), '押すと開く').toHaveValue(/nope/);
    await p.keyboard.press('Control+z');
    await wait(p, 60);
    for (let i = 0; i < 4 && /nope|\| $/.test(await getCode(p).inputValue()); i++) await p.keyboard.press('Control+z');
    await p.keyboard.press('Control+Shift+Enter');
    await check.poll(() => listRows(p), '直る').not.toMatch(/!/);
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
    await check(getCode(p), '定義へ').toHaveValue(/synth wob/);
    await check.poll(() => getSelected(p), '定義へ').toBe('wob');
  });

  await test.step('削除と取り消し', async () => {
    await getRow(p, 'fx/dirt').hover();
    await getRow(p, 'fx/dirt').locator('.del').click();
    await check.poll(() => listRows(p), '消えてフォルダは残る').toMatch(/(^| )fx( |$)/);
    await check.poll(() => listRows(p), '消えてフォルダは残る').not.toMatch(/dirt/);
    await check(getApply(p), 'Apply 待ち').toHaveClass(DUE);
    await p.click('#msg .undo');
    await check.poll(() => listRows(p), '戻る').toMatch(/fx\/dirt/);
    await check(getApply(p), '戻る').not.toHaveClass(DUE);
  });

  await test.step('開き直す', async () => {
    const all = await listRows(p);
    await getRow(p, 'voices').click();
    await wait(p);
    await p.reload();
    await wait(p, 600);
    await check.poll(() => listRows(p), '覚えている').toBe(all);
    await check.poll(() => listTabs(p), 'タブも').toMatch(/voices\/lead/);
    await check.poll(() => listRows(p), '鳴らせる').not.toMatch(/!/);
    await p.keyboard.press('Control+b');
    await check(getTree(p), 'Ctrl+B で閉じる').toBeHidden();
    await takeShot(p, 'g4');
    await p.keyboard.press('Control+b');
    await check(getTree(p), '開く').toBeVisible();
  });
});

test('ファイルに分かれた曲例を開く', async ({ open }) => {
  const p = await open(1280, 860, 'dark', { prepare });
  await openExample(p, 'Dub kit');
  await check.poll(() => listRows(p), '曲例のファイル').toBe('main dub dub/drums dub/space dub/tones');
  await check.poll(() => listRows(p), '誤りなし').not.toMatch(/!/);
  await wait(p, 200);
  await p.click('#play');
  await getRow(p, 'dub/tones').click();
  await wait(p, 1500);
  await takeShot(p, 'g5');
  await pressEnd(p);
  await p.keyboard.type('# mine');
  await openExample(p, 'Dub kit');
  await check.poll(() => listRows(p), '手を加えたものは残す').toMatch(/kept\/dub\/tones/);
  await check(getMsg(p), '手を加えたものは残す').toHaveText(/kept\/dub/);
  await wait(p, 200);
  await p.keyboard.press('Control+Shift+Enter');
  await wait(p);
  await check.poll(() => listRows(p), '誤りは出ない').not.toMatch(/!/);
  await p.locator('#play').focus();
  await p.keyboard.press('Control+z');
  await wait(p);
  await check(getCode(p), 'main は戻せる').toHaveValue(/import dub|kick/);
});

test('狭い画面では、選ぶと木が閉じる', async ({ open }) => {
  const p = await open(390, 800, 'light', { prepare });
  await check(getTree(p), '木は閉じている').toBeHidden();
  await p.click('#tabs .fold');
  await wait(p);
  await p.locator('#tree .bar .new').first().click();
  await p.keyboard.type('fn/x');
  await p.keyboard.press('Enter');
  await check(getTree(p), '作ると閉じる').toBeHidden();
  await check.poll(() => listTabs(p), '作ると閉じる').toBe('main fn/x');
  await wait(p);
  await p.keyboard.type('fn x(a) = a*2');
  await p.click('#tabs .fold');
  await wait(p, 200);
  await takeShot(p, 'g6');
  await checkFit(p);
  await getRow(p, 'main').click();
  await check(getTree(p), '選ぶと閉じる').toBeHidden();
  await check(getCode(p), '選ぶと閉じる').toHaveValue(OLD);
  await takeShot(p, 'g7');
});
