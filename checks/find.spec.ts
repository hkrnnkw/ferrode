// 検索と置換
import type { Page } from '@playwright/test';
import { enter, getLine, getSide, test as magnet } from './magnet.ts';
import { check, getCode, checkFit, getSelected, takeShot, test, wait } from './kit.ts';

const SRC = 'tempo 120\n\nkick: x... x... | bd\nhat: hh*8 | gain 0.4\nlow: bd . bd . | lpf 400\nend: x | cp\n';
const prepare = async (p: Page) => {
  await p.addInitScript(
    s => {
      if (!localStorage.getItem('ferrode.files')) localStorage.setItem('ferrode.files', s);
    },
    JSON.stringify({ main: SRC, files: { 'synths/lead': 'synth lead = saw(freq)\n# bd\n' } }),
  );
};
const getFind = (p: Page) => p.getByRole('textbox', { name: 'Find', exact: true });
const getInto = (p: Page) => p.getByRole('textbox', { name: 'Replace', exact: true });
const getCount = (p: Page) => p.locator('#find output');
/** コードの欄で選んでいる範囲 */
const getRange = (p: Page) => getCode(p).evaluate((c: HTMLTextAreaElement) => [c.selectionStart, c.selectionEnd]);
const findNth = (s: string, n: number) => SRC.split(s).slice(0, n).join(s).length;
const put = (p: Page, from: number, to = from) =>
  getCode(p).evaluate(
    (c: HTMLTextAreaElement, [a, b]) => {
      c.focus();
      c.setSelectionRange(a, b);
    },
    [from, to],
  );

test('Ctrl+F と ⌘F で開き、前後へ回り、Esc で見つけた所へ戻る', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare });
  await check(p.locator('#find')).toBeHidden();
  for (const key of ['Control+f', 'Meta+f']) {
    await p.locator('#play').focus();
    await p.keyboard.press(key);
    await check(getFind(p), key).toBeFocused();
    await p.keyboard.press('Escape');
    await check(p.locator('#find'), key).toBeHidden();
    await check(getCode(p), key).toBeFocused();
  }
  await put(p, 0);
  await p.keyboard.press('Control+f');
  await check(getFind(p), 'カーソルの言葉').toHaveValue('tempo');
  await check(getInto(p), '置換の欄は、頼むまで出さない').toBeHidden();
  await p.keyboard.type('bd');
  await check(getCount(p)).toHaveText('1 / 3');
  await p.keyboard.press('Enter');
  await check(getCount(p)).toHaveText('2 / 3');
  await takeShot(p, 'find');
  await p.keyboard.press('Shift+Enter');
  await p.keyboard.press('Shift+Enter');
  await check(getCount(p), '反対の端へ').toHaveText('3 / 3');
  await p.keyboard.press('F3');
  await check(getCount(p)).toHaveText('1 / 3');
  await p.keyboard.press('Control+g');
  await check(getCount(p)).toHaveText('2 / 3');
  await check(getCode(p), '探すだけでは変わらない').toHaveValue(SRC);
  await p.keyboard.press('Escape');
  check(await getRange(p)).toEqual([findNth('bd', 2), findNth('bd', 2) + 2]);
  await check.poll(() => getSelected(p)).toBe('bd');
  await p.keyboard.press('F3');
  await check(getCount(p), '閉じた後も、続きから').toHaveText('3 / 3');
  await check(getCode(p), '書いている所の焦点は奪わない').toBeFocused();
  await p.keyboard.press('Escape');
  await check(p.locator('#find'), 'コードの欄の Esc でも閉じる').toBeHidden();
});

test('名前を打っている欄からも、ブラウザの検索ではなくこちらが開く', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare });
  await p.locator('#tree .bar .new').first().click();
  await check(p.locator('#tree input')).toBeFocused();
  await p.keyboard.press('Control+f');
  await check(getFind(p)).toBeFocused();
  await p.click('#more');
  await p.keyboard.press('Control+f');
  await check(p.locator('#menu')).toBeHidden();
  await check(getFind(p)).toBeFocused();
});

test('探し方を選び、コードやファイルが変われば数え直す', async ({ open }) => {
  const p = await open(1280, 860, 'dark', { prepare });
  await p.keyboard.press('Control+f');
  await p.keyboard.type('H');
  await check(getCount(p)).toHaveText('1 / 3');
  await p.keyboard.press('Alt+c');
  await check(getCount(p)).toHaveText('None');
  await p.keyboard.press('Alt+c');
  await p.keyboard.press('Alt+w');
  await getFind(p).fill('hat');
  await check(getCount(p)).toHaveText('1 / 1');
  await p.keyboard.press('Alt+w');
  await p.keyboard.press('Alt+r');
  await getFind(p).fill('(');
  await check(getCount(p)).toHaveText('Invalid');
  await getFind(p).fill('^\\w+:');
  await check(getCount(p)).toHaveText('2 / 4');
  await p.keyboard.press('Alt+r');
  await getFind(p).fill('bd');
  await put(p, SRC.length);
  await check(getCount(p), 'どれも選んでいない').toHaveText('? / 3');
  await p.keyboard.type('a: bd');
  await check(getCount(p)).toHaveText('? / 4');
  await p.locator('#tree li[data-path="synths/lead"]').click();
  await check(getCount(p), '開いているファイルだけ').toHaveText('? / 1');
});

test('一つずつ、またはまとめて置き換え、Ctrl+Z で戻す', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare });
  await put(p, findNth('bd', 1), findNth('bd', 1) + 2);
  await p.keyboard.press('Control+h');
  await check(getFind(p), '選んでいる文字').toHaveValue('bd');
  await check(getCount(p)).toHaveText('1 / 3');
  await p.keyboard.press('Control+h');
  await check(getInto(p)).toBeFocused();
  await p.keyboard.type('bd2');
  await p.keyboard.press('Enter');
  await check(getCode(p)).toHaveValue(SRC.replace('bd', 'bd2'));
  await check(getCount(p), '入れた文字の中は飛ばして次へ').toHaveText('2 / 3');
  await p.keyboard.press('Control+z');
  await check(getCode(p), '欄の中からでも戻る').toHaveValue(SRC);
  await check(getInto(p)).toHaveValue('bd2');
  await p.keyboard.press('Control+Alt+Enter');
  await check(getCode(p)).toHaveValue(SRC.replaceAll('bd', 'bd2'));
  await check(p.locator('#msg')).toHaveText('3 か所を置き換えました');
  await check(p.locator('#apply'), '鳴らすのは Apply を待つ').toHaveClass(/\bdue\b/);
  await takeShot(p, 'replace');
  await p.keyboard.press('Control+z');
  await check(getCode(p), '一度で戻る').toHaveValue(SRC);
  await p.getByRole('button', { name: 'すべて置き換える' }).click();
  await check(getCode(p)).toHaveValue(SRC.replaceAll('bd', 'bd2'));
  await p.keyboard.press('Control+z');
  await check(getCode(p), 'ボタンの上からでも戻る').toHaveValue(SRC);
});

test('狭い画面でも収まり、見つけた所が見える', async ({ open }) => {
  const p = await open(360, 640, 'dark', {
    prepare: async q => {
      await q.addInitScript(
        s => localStorage.setItem('ferrode.files', s),
        JSON.stringify({ main: `tempo 120\n${'# line\n'.repeat(80)}kick: x | bd\n` }),
      );
    },
  });
  await p.click('#more');
  await p.click('#help');
  await p.keyboard.press('Control+h');
  await check(p.locator('#ref'), '早見表をどける').toBeHidden();
  await p.keyboard.type('bd');
  await wait(p);
  await checkFit(p);
  await check.poll(() => getFind(p).evaluate(i => i.getBoundingClientRect().width), '打てる幅').toBeGreaterThan(90);
  await check.poll(() => p.locator('#editor').evaluate(e => e.scrollTop)).toBeGreaterThan(1000);
  await takeShot(p, 'narrow');
});

test('置き換えた後も、取り消した後も、広い範囲を選んだままにしない', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare });
  await p.keyboard.press('Control+h');
  await p.keyboard.type('bd');
  await getInto(p).fill('clap');
  await p.keyboard.press('Control+f');
  await p.keyboard.press('Control+Alt+Enter');
  const after = SRC.replaceAll('bd', 'clap');
  await check(getCode(p)).toHaveValue(after);
  const end = after.indexOf('clap') + 4;
  check(await getRange(p), '置き換えた所の後ろ').toEqual([end, end]);
  await p.keyboard.press('Control+z');
  await check(getCode(p)).toHaveValue(SRC);
  const [a, b] = await getRange(p);
  check(b - a, '取り消した後').toBe(0);
  await p.keyboard.press('Control+Shift+z');
  await check(getCode(p), 'やり直す').toHaveValue(after);
  await p.keyboard.press('Control+z');
  await check(getCode(p), 'やり直した後も戻る').toHaveValue(SRC);
  await p.keyboard.press('Control+y');
  await check(getCode(p)).toHaveValue(after);
  // 欄の外から戻しても、広がらない
  await put(p, after.lastIndexOf('clap'), after.lastIndexOf('clap') + 4);
  await p.locator('#play').focus();
  await p.keyboard.press('Control+z');
  await check(getCode(p)).toHaveValue(SRC);
  const [c, d] = await getRange(p);
  check(d - c, '外から').toBe(0);
});

test('並んだ同じ文字の中では、選んだものを置き換える', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare });
  await getCode(p).fill('kick: xxxx | bd\n');
  await put(p, 8, 9);
  await p.keyboard.press('Control+h');
  check(await getRange(p)).toEqual([8, 9]);
  await p.keyboard.press('Control+h');
  await p.keyboard.type('.');
  await p.keyboard.press('Enter');
  await check(getCode(p)).toHaveValue('kick: xx.x | bd\n');
});

test('開いて閉じただけなら、書いていた所へ戻る', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare });
  const at = SRC.indexOf('kick') + 2;
  await put(p, at);
  await p.keyboard.press('Control+f');
  await check(getFind(p)).toHaveValue('kick');
  await p.keyboard.press('Escape');
  check(await getRange(p)).toEqual([at, at]);
});

test('取り消した所まで送る', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare });
  await getCode(p).fill(`a: x | bd\n${'# line\n'.repeat(80)}b: x | bd\n`);
  await put(p, 0);
  await p.keyboard.press('Control+h');
  await getFind(p).fill('bd');
  await getInto(p).fill('cp');
  await p.keyboard.press('Enter');
  const getTop = () => p.locator('#editor').evaluate(e => e.scrollTop);
  await check.poll(getTop).toBeGreaterThan(1000);
  await p.keyboard.press('Control+z');
  await check.poll(getTop).toBeLessThan(200);
});

test('終わらない正規表現は打ち切り、画面は動き続ける', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare });
  await getCode(p).fill(`# ${'word '.repeat(14)}end!\n${SRC}`);
  await p.keyboard.press('Control+f');
  await p.keyboard.press('Alt+r');
  await getFind(p).fill('^# (\\w+ ?)+:');
  await check(getCount(p)).toHaveText('Too slow');
  await getFind(p).fill('(b)d');
  await check(getCount(p), '打ち切った後も探せる').toHaveText('1 / 3');
  await p.keyboard.press('Control+h');
  await getInto(p).fill('$1$1');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Enter');
  await check(getCode(p)).toHaveValue(/kick: x\.\.\. x\.\.\. \| bb\n[^]*low: bb \. bd/);
});

test('演奏中にすべて置き換えても、間の行は光り続ける', async ({ open }) => {
  const p = await open(1280, 860, 'light', { prepare });
  await getCode(p).fill('kick: x x x x | bd\nhat: hh*16 | gain 0.4\nlow: bd*8 | lpf 400\n');
  await p.click('#play');
  /** いま光っている行の番号 */
  const getLit = () =>
    p.evaluate(() => {
      const rows = [...(CSS.highlights.get('active') ?? [])].map(
        r => (r.startContainer as Text).data.slice(0, r.startOffset).split('\n').length,
      );
      return rows.includes(2);
    });
  await check.poll(getLit, '始め').toBe(true);
  await p.keyboard.press('Control+h');
  await getFind(p).fill('bd');
  await getInto(p).fill('cp');
  await p.keyboard.press('Control+Alt+Enter');
  await check(getCode(p)).toHaveValue(/cp\*8/);
  await wait(p, 300);
  await check.poll(getLit, '置き換えた後').toBe(true);
});

magnet('磁石の下書きは、見ている一致を隠さない', async ({ openMagnet }) => {
  const p = await openMagnet(1280, 860, 'light');
  await getCode(p).fill(`${Array.from({ length: 24 }, (_, i) => `t${i}: x . x | bd`).join('\n')}\n`);
  await p.keyboard.press('Control+Enter');
  await enter(p);
  await p.click('#magnet .tabs [data-key="track t8"]');
  await getSide(p, 'up').click();
  await wait(p, 600);
  await p.keyboard.press('Control+f');
  await getFind(p).fill('bd');
  for (let i = 0; i < 30 && !(await getCount(p).textContent())?.startsWith('10 '); i++) await p.keyboard.press('Enter');
  await check(getCount(p)).toHaveText('10 / 24');
  await check(p.locator('#pull')).toHaveClass(/pinned/);
  await p.keyboard.press('Escape');
  await getLine(p).click();
  await p.keyboard.press('Control+f');
  await check(getFind(p), '下書きを書いている所からも開く').toBeFocused();
});

test('メニューからも開き、指だけで置き換えられる', async ({ open }) => {
  const p = await open(360, 640, 'light', { prepare });
  await p.click('#more');
  await takeShot(p, 'menu');
  await p.click('#seek');
  await check(p.locator('#menu')).toBeHidden();
  await check(getFind(p)).toBeFocused();
  await getFind(p).fill('bd');
  await p.click('#find .fold');
  await getInto(p).fill('cp');
  await p.locator('#find .word').last().click();
  await check(getCode(p)).toHaveValue(SRC.replaceAll('bd', 'cp'));
});
