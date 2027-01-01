// 曲を失わないための保存
import { readFile as read } from 'node:fs/promises';
import { check, code, fits, msg, shot, test } from './kit.ts';

test('二つのタブで別のものを書いたら、どちらを残すか選ぶ', async ({ open }) => {
  const a = await open(1280, 860, 'light', { lang: 'ja' });
  const b = await a.context().newPage();
  await b.goto(a.url());
  await check(b.locator('#examples button').first()).toBeAttached();
  const alarm = b.locator('#alarm');
  await code(a).fill('a: 0 | pluck');
  await check(a.locator('#alarm'), '先に書いた方は何も出ない').toBeHidden();
  await code(b).fill('b: 0 | pluck');
  await check(alarm, '後から書いた方に出る').toHaveText(/別のタブ/);
  await check(a.locator('#alarm')).toBeHidden();
  await shot(b, 'clash');
  await b.click('#apply');
  await check(alarm, 'ほかの知らせに流されない').toBeVisible();

  await b.click('#alarm button:has-text("Use the other")');
  await check(code(b), 'もう一方を開き直す').toHaveValue('a: 0 | pluck');
  await check(alarm).toBeHidden();
  await code(b).fill('b: 1 | pluck');
  await check(alarm, '開き直した後は、ふつうに保存する').toBeHidden();

  await code(a).fill('a: 2 | pluck');
  await a.click('#alarm button:has-text("Keep this tab")');
  await check(a.locator('#alarm')).toBeHidden();
  await a.reload();
  await check(code(a), 'こちらで上書きした').toHaveValue('a: 2 | pluck');
});

test('保存できなければ知らせ、ZIP で逃がせる', async ({ open }) => {
  const p = await open(390, 800, 'dark', {
    lang: 'ja',
    before: async q => {
      await q.addInitScript(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException('full', 'QuotaExceededError');
        };
      });
    },
  });
  const alarm = p.locator('#alarm');
  await check(alarm, '書くまでは出ない').toBeHidden();
  await code(p).fill('a: 0 | pluck');
  await check(alarm).toHaveText(/保存できません/);
  await fits(p);
  await shot(p, 'failed');
  const download = p.waitForEvent('download');
  await p.click('#alarm button:has-text("Save files")');
  check((await download).suggestedFilename()).toBe('ferrode-files.zip');
  await p.click('#alarm button:has-text("Dismiss")');
  await code(p).fill('a: 1 | pluck');
  await check(alarm, '一度閉じたら出さない').toBeHidden();
});

test('ファイル一式を保存して、別のブラウザで開く', async ({ open }) => {
  const files = { 'synths/wob': 'synth wob = saw(freq)' };
  const from = await open(1280, 860, 'light', {
    lang: 'ja',
    before: async q => {
      await q.addInitScript(f => {
        localStorage.setItem('ferrode.files', JSON.stringify({ main: 'import synths/wob\n\na: 0 | wob', files: f }));
      }, files);
    },
  });
  await from.click('#more');
  await shot(from, 'menu');
  const download = from.waitForEvent('download');
  await from.click('#save');
  const zip = await (await download).path();

  const to = await open(1280, 860, 'dark', { lang: 'ja' });
  const before = await code(to).inputValue();
  const chooser = to.waitForEvent('filechooser');
  await to.click('#more');
  await to.click('#load');
  await (await chooser).setFiles({ name: 'x.zip', mimeType: 'application/zip', buffer: await read(zip) });
  await check(code(to)).toHaveValue('import synths/wob\n\na: 0 | wob');
  await check(msg(to)).toHaveText(/ファイルを開きました/);
  await check(to.locator('#tree li[data-path="synths/wob"]')).toBeVisible();
  await to.focus('#code');
  await to.keyboard.press('Control+z');
  await check(code(to), '前の曲に戻せる').toHaveValue(before);

  await to.setInputFiles('#pick', { name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('nope') });
  await check(msg(to), '読めないとき').toHaveText(/ZIP ファイルではありません/);
});
