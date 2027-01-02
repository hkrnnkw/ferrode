// 検索と置換
import type { Page } from '@playwright/test';
import { check, code, fits, selected, shot, test, W } from './kit.ts';

const SRC = 'tempo 120\n\nkick: x... x... | bd\nhat: hh*8 | gain 0.4\nlow: bd . bd . | lpf 400\nend: x | cp\n';
const before = async (p: Page) => {
  await p.addInitScript(
    s => {
      if (!localStorage.getItem('ferrode.files')) localStorage.setItem('ferrode.files', s);
    },
    JSON.stringify({ main: SRC, files: { 'synths/lead': 'synth lead = saw(freq)\n# bd\n' } }),
  );
};
const find = (p: Page) => p.getByRole('textbox', { name: 'Find', exact: true });
const into = (p: Page) => p.getByRole('textbox', { name: 'Replace', exact: true });
const count = (p: Page) => p.locator('#find output');
/** コードの欄で選んでいる範囲 */
const range = (p: Page) => code(p).evaluate((c: HTMLTextAreaElement) => [c.selectionStart, c.selectionEnd]);
const nth = (s: string, n: number) => SRC.split(s).slice(0, n).join(s).length;
const put = (p: Page, from: number, to = from) =>
  code(p).evaluate(
    (c: HTMLTextAreaElement, [a, b]) => {
      c.focus();
      c.setSelectionRange(a, b);
    },
    [from, to],
  );

test('Ctrl+F と ⌘F で開き、前後へ回り、Esc で見つけた所へ戻る', async ({ open }) => {
  const p = await open(1280, 860, 'light', { before });
  await check(p.locator('#find')).toBeHidden();
  for (const key of ['Control+f', 'Meta+f']) {
    await p.locator('#play').focus();
    await p.keyboard.press(key);
    await check(find(p), key).toBeFocused();
    await p.keyboard.press('Escape');
    await check(p.locator('#find'), key).toBeHidden();
    await check(code(p), key).toBeFocused();
  }
  await put(p, 0);
  await p.keyboard.press('Control+f');
  await check(find(p), 'カーソルの言葉').toHaveValue('tempo');
  await check(into(p), '置換の欄は、頼むまで出さない').toBeHidden();
  await p.keyboard.type('bd');
  await check(count(p)).toHaveText('1 / 3');
  await p.keyboard.press('Enter');
  await check(count(p)).toHaveText('2 / 3');
  await shot(p, 'find');
  await p.keyboard.press('Shift+Enter');
  await p.keyboard.press('Shift+Enter');
  await check(count(p), '反対の端へ').toHaveText('3 / 3');
  await p.keyboard.press('F3');
  await check(count(p)).toHaveText('1 / 3');
  await p.keyboard.press('Control+g');
  await check(count(p)).toHaveText('2 / 3');
  await check(code(p), '探すだけでは変わらない').toHaveValue(SRC);
  await p.keyboard.press('Escape');
  check(await range(p)).toEqual([nth('bd', 2), nth('bd', 2) + 2]);
  await check.poll(() => selected(p)).toBe('bd');
  await p.keyboard.press('F3');
  await check(count(p), '閉じた後も、続きから').toHaveText('3 / 3');
  await check(code(p), '書いている所の焦点は奪わない').toBeFocused();
  await p.keyboard.press('Escape');
  await check(p.locator('#find'), 'コードの欄の Esc でも閉じる').toBeHidden();
});

test('名前を打っている欄からも、ブラウザの検索ではなくこちらが開く', async ({ open }) => {
  const p = await open(1280, 860, 'light', { before });
  await p.locator('#tree .bar .new').first().click();
  await check(p.locator('#tree input')).toBeFocused();
  await p.keyboard.press('Control+f');
  await check(find(p)).toBeFocused();
  await p.click('#more');
  await p.keyboard.press('Control+f');
  await check(p.locator('#menu')).toBeHidden();
  await check(find(p)).toBeFocused();
});

test('探し方を選び、コードやファイルが変われば数え直す', async ({ open }) => {
  const p = await open(1280, 860, 'dark', { before });
  await p.keyboard.press('Control+f');
  await p.keyboard.type('H');
  await check(count(p)).toHaveText('1 / 3');
  await p.keyboard.press('Alt+c');
  await check(count(p)).toHaveText('None');
  await p.keyboard.press('Alt+c');
  await p.keyboard.press('Alt+w');
  await find(p).fill('hat');
  await check(count(p)).toHaveText('1 / 1');
  await p.keyboard.press('Alt+w');
  await p.keyboard.press('Alt+r');
  await find(p).fill('(');
  await check(count(p)).toHaveText('Invalid');
  await find(p).fill('^\\w+:');
  await check(count(p)).toHaveText('2 / 4');
  await p.keyboard.press('Alt+r');
  await find(p).fill('bd');
  await put(p, SRC.length);
  await check(count(p), 'どれも選んでいない').toHaveText('? / 3');
  await p.keyboard.type('a: bd');
  await check(count(p)).toHaveText('? / 4');
  await p.locator('#tree li[data-path="synths/lead"]').click();
  await check(count(p), '開いているファイルだけ').toHaveText('? / 1');
});

test('一つずつ、またはまとめて置き換え、Ctrl+Z で戻す', async ({ open }) => {
  const p = await open(1280, 860, 'light', { before });
  await put(p, nth('bd', 1), nth('bd', 1) + 2);
  await p.keyboard.press('Control+h');
  await check(find(p), '選んでいる文字').toHaveValue('bd');
  await check(count(p)).toHaveText('1 / 3');
  await p.keyboard.press('Control+h');
  await check(into(p)).toBeFocused();
  await p.keyboard.type('bd2');
  await p.keyboard.press('Enter');
  await check(code(p)).toHaveValue(SRC.replace('bd', 'bd2'));
  await check(count(p), '入れた文字の中は飛ばして次へ').toHaveText('2 / 3');
  await p.keyboard.press('Control+z');
  await check(code(p), '欄の中からでも戻る').toHaveValue(SRC);
  await check(into(p)).toHaveValue('bd2');
  await p.keyboard.press('Control+Alt+Enter');
  await check(code(p)).toHaveValue(SRC.replaceAll('bd', 'bd2'));
  await check(p.locator('#msg')).toHaveText('3 か所を置き換えました');
  await check(p.locator('#apply'), '鳴らすのは Apply を待つ').toHaveClass(/\bdue\b/);
  await shot(p, 'replace');
  await p.keyboard.press('Control+z');
  await check(code(p), '一度で戻る').toHaveValue(SRC);
  await p.getByRole('button', { name: 'すべて置き換える' }).click();
  await check(code(p)).toHaveValue(SRC.replaceAll('bd', 'bd2'));
  await p.keyboard.press('Control+z');
  await check(code(p), 'ボタンの上からでも戻る').toHaveValue(SRC);
});

test('狭い画面でも収まり、見つけた所が見える', async ({ open }) => {
  const p = await open(360, 640, 'dark', {
    before: async q => {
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
  await W(p);
  await fits(p);
  await check.poll(() => find(p).evaluate(i => i.getBoundingClientRect().width), '打てる幅').toBeGreaterThan(90);
  await check.poll(() => p.locator('#editor').evaluate(e => e.scrollTop)).toBeGreaterThan(1000);
  await shot(p, 'narrow');
});
