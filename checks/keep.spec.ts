// 曲を失わないための保存
import { readFile as read } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { EXAMPLE_LESSONS } from '../examples/index.ts';
import { zip } from '../src/runtime/zip.ts';
import { getApply, check, getCode, DUE, checkFit, getMsg, takeShot, test, wait } from './kit.ts';

test('初めて開いたときは First step で、全部消した後に開き直すと空のまま', async ({ open }) => {
  const p = await open(1280, 860, 'light', { first: true });
  const a = p.locator('#lanes li[data-name="a"]');
  await check(getCode(p)).toHaveValue(EXAMPLE_LESSONS[0].code);
  await check(p.locator('#lanes li[data-name="kick"]'), 'そのまま鳴らせる').toBeVisible();
  await check(getMsg(p), '何も知らせない').toBeEmpty();
  await p.click('#play');
  await getCode(p).fill('a: 0 | pluck');
  await p.click('#apply');
  await check(a, '書き換えられる').toBeVisible();
  await p.reload();
  await check(getCode(p), '書いた曲は残る').toHaveValue('a: 0 | pluck');
  await getCode(p).fill('');
  await p.click('#apply');
  await check(a).toHaveCount(0);
  await p.reload();
  await check(getCode(p), '曲例に戻らない').toHaveValue('');
});

test('二つのタブで別のものを書いたら、どちらを残すか選ぶ', async ({ open }) => {
  const a = await open(1280, 860, 'light', { lang: 'ja' });
  const b = await a.context().newPage();
  await b.goto(a.url());
  await check(b.locator('#examples button').first()).toBeAttached();
  const alarm = b.locator('#alarm');
  await getCode(a).fill('a: 0 | pluck');
  await check(a.locator('#alarm'), '先に書いた方は何も出ない').toBeHidden();
  await getCode(b).fill('b: 0 | pluck');
  await check(alarm, '後から書いた方に出る').toHaveText(/別のタブ/);
  await check(a.locator('#alarm')).toBeHidden();
  await takeShot(b, 'clash');
  await b.click('#apply');
  await check(alarm, 'ほかの知らせに流されない').toBeVisible();

  await b.click('#alarm button:has-text("Use the other")');
  await check(getCode(b), 'もう一方を開き直す').toHaveValue('a: 0 | pluck');
  await check(alarm).toBeHidden();
  await getCode(b).fill('b: 1 | pluck');
  await check(alarm, '開き直した後は、ふつうに保存する').toBeHidden();

  await getCode(a).fill('a: 2 | pluck');
  await a.click('#alarm button:has-text("Keep this tab")');
  await check(a.locator('#alarm')).toBeHidden();
  await a.reload();
  await check(getCode(a), 'こちらで上書きした').toHaveValue('a: 2 | pluck');
});

test('保存できなければ知らせ、ZIP で逃がせる', async ({ open }) => {
  const p = await open(390, 800, 'dark', {
    lang: 'ja',
    prepare: async q => {
      await q.addInitScript(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException('full', 'QuotaExceededError');
        };
      });
    },
  });
  const alarm = p.locator('#alarm');
  await check(alarm, '書くまでは出ない').toBeHidden();
  await getCode(p).fill('a: 0 | pluck');
  await check(alarm).toHaveText(/保存できません/);
  await checkFit(p);
  await takeShot(p, 'failed');
  const download = p.waitForEvent('download');
  await p.click('#alarm button:has-text("Save files")');
  check((await download).suggestedFilename()).toBe('ferrode-files.zip');
  await p.click('#alarm button:has-text("Dismiss")');
  await getCode(p).fill('a: 1 | pluck');
  await check(alarm, '一度閉じたら出さない').toBeHidden();
});

test('ファイル一式を保存して、別のブラウザで開く', async ({ open }) => {
  const files = { 'synths/wob': 'synth wob = saw(freq)' };
  const from = await open(1280, 860, 'light', {
    lang: 'ja',
    prepare: async q => {
      await q.addInitScript(f => {
        localStorage.setItem('ferrode.files', JSON.stringify({ main: 'import synths/wob\n\na: 0 | wob', files: f }));
      }, files);
    },
  });
  await from.click('#more');
  await takeShot(from, 'menu');
  const download = from.waitForEvent('download');
  await from.click('#save');
  const zip = await (await download).path();

  const to = await open(1280, 860, 'dark', { lang: 'ja' });
  const before = await getCode(to).inputValue();
  const chooser = to.waitForEvent('filechooser');
  await to.click('#more');
  await to.click('#load');
  await (await chooser).setFiles({ name: 'x.zip', mimeType: 'application/zip', buffer: await read(zip) });
  await check(getCode(to)).toHaveValue('import synths/wob\n\na: 0 | wob');
  await check(getMsg(to)).toHaveText(/ファイルを開きました/);
  await check(to.locator('#tree li[data-path="synths/wob"]')).toBeVisible();
  await to.focus('#code');
  await to.keyboard.press('Control+z');
  await check(getCode(to), '前の曲に戻せる').toHaveValue(before);

  await to.setInputFiles('#pick', { name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('nope') });
  await check(getMsg(to), '読めないとき').toHaveText(/ZIP ファイルではありません/);
});

/** 保存してあるファイルを置いておく */
const prepareFiles = (main: string, files: Record<string, string>) => async (p: Page) => {
  await p.addInitScript(s => {
    if (!localStorage.getItem('ferrode.files')) localStorage.setItem('ferrode.files', s);
  }, JSON.stringify({ main, files }));
};
const openZip = (p: Page, files: Record<string, string>) =>
  p.setInputFiles('#pick', {
    name: 'x.zip',
    mimeType: 'application/zip',
    buffer: Buffer.concat(zip(Object.entries(files).map(([n, t]) => [n, new TextEncoder().encode(t)]))),
  });

test('上書きを選んでも保存できなければ、そう知らせる', async ({ open }) => {
  const a = await open(1280, 860, 'light', { lang: 'ja' });
  const b = await a.context().newPage();
  await b.goto(a.url());
  await check(b.locator('#examples button').first()).toBeAttached();
  await getCode(a).fill('a: 0 | pluck');
  await getCode(b).fill('b: 0 | pluck');
  await b.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await b.click('#alarm button:has-text("Keep this tab")');
  await check(b.locator('#alarm')).toHaveText(/保存できません/);
  await getCode(b).fill('b: 1 | pluck');
  await check(b.locator('#alarm'), '続けて書いても、選んだことを忘れない').toHaveText(/保存できません/);
});

test('ZIP を開いた結果は、どれも消さずに知らせる', async ({ open }) => {
  const p = await open(1280, 860, 'light', { lang: 'ja', prepare: prepareFiles('a: 0', { 'fx/a': 'fx a = in' }) });
  await openZip(p, { 'main.ferrode': 'a: 0 | plucc', 'fx/a.ferrode': 'fx a = in*0.5', 'fx/b+c.ferrode': '# x' });
  await check(getMsg(p), '移した先').toHaveText(/kept\/fx\/a/);
  await check(getMsg(p), '読まなかったもの').toHaveText(/fx\/b\+c/);
  await check(getMsg(p), '誤り').toHaveText(/plucc/);
  await takeShot(p, 'notes');
  await openZip(p, { 'fx/a.ferrode': 'fx a = in*0.7', 'fx/b+c.ferrode': '# x' });
  await check(getMsg(p), 'main のない ZIP でも').toHaveText(/kept\/fx\/a-2/);
  await p.waitForTimeout(1700);
  await check(getMsg(p), '入力中の診断に流されない').toHaveText(/kept\/fx\/a-2/);
});

test('手元のファイルと ZIP のフォルダが同じ名前でも、開いた曲が鳴る', async ({ open }) => {
  const p = await open(1280, 860, 'light', {
    lang: 'ja',
    prepare: prepareFiles('a: 0', { lead: 'synth old = sine(freq)' }),
  });
  await openZip(p, { 'main.ferrode': 'import lead\n\na: 0 | wob', 'lead/wob.ferrode': 'synth wob = saw(freq)' });
  await check(getCode(p)).toHaveValue(/import lead/);
  await check(p.locator('#tree li[data-path="kept/lead"]')).toBeVisible();
  await check(p.locator('#tree li[data-path="main"]')).not.toHaveClass(/bad/);
  await check(getMsg(p)).toHaveText(/kept\/lead/);
});

test('main のない ZIP は、いまの main を変えない', async ({ open }) => {
  const p = await open(1280, 860, 'light', { lang: 'ja', prepare: prepareFiles('a: 0', {}) });
  await openZip(p, { 'synths/main.ferrode': 'synth m = sine(freq)', 'fx/q.ferrode': 'fx q = in' });
  await check(p.locator('#tree li[data-path="synths/main"]')).toBeVisible();
  await check(getCode(p)).toHaveValue('a: 0');
});

// 保存先を尋ねたときの、claude.ai の返事。null は、ふつうのサーバーに置いたページ
for (const [name, answer, shown] of [
  ['ふつうのサーバーに置いたページ', null, true],
  ['claude.ai で、保存先をもらえたとき', 'yes', true],
  ['claude.ai で、保存先をもらえないとき', 'no', false],
  ['claude.ai で、返事を待つ間', 'wait', false],
] as const)
  test(`保存のボタンは、保存できるときだけ出る: ${name}`, async ({ open }) => {
    const p = await open(1280, 860, 'light', {
      lang: 'en',
      host: 'ferrode.localhost',
      prepare: async q => {
        await q.addInitScript(a => {
          if (!a) return;
          const use = (k: string) =>
            a === 'wait'
              ? new Promise(() => {})
              : Promise.resolve(a === 'yes' && k === 'downloads' ? { save: async () => {} } : null);
          Object.assign(window, { claude: { use } });
        }, answer);
      },
    });
    await p.click('#more');
    await check(p.locator('#load')).toBeVisible();
    for (const id of ['#wav', '#save']) await check(p.locator(id), id).toBeVisible({ visible: shown });
  });

test('音が多すぎる曲を開いても、画面は止まらない', async ({ open }) => {
  const p = await open(1280, 860, 'light', { lang: 'ja' });
  const main = 'k: x*1000000000 | bd\nh: x*4 | hh\n';
  await p.setInputFiles('#pick', {
    name: 'x.zip',
    mimeType: 'application/zip',
    buffer: Buffer.concat(zip([['main.ferrode', new TextEncoder().encode(main)]])),
  });
  await check(getCode(p)).toHaveValue(main);
  await check(getMsg(p)).toContainText('k は、1 小節目の音が多すぎます');
  await check(p.locator('#lanes li[data-name="h"]'), 'ほかのトラックは使える').toBeVisible();
  await takeShot(p, 'full');
  await p.reload();
  await check(getCode(p), '開き直しても止まらない').toHaveValue(main);
  await check(p.locator('#lanes li[data-name="h"]')).toBeVisible();
});

test('前に開いたとき固まっていれば、反映せずに文字だけを見せる', async ({ open }) => {
  const main = 'a: 0 2 4 | pluck';
  const p = await open(1280, 860, 'dark', {
    lang: 'ja',
    prepare: async q => {
      await q.addInitScript(s => {
        if (localStorage.getItem('ferrode.files')) return;
        localStorage.setItem('ferrode.files', s);
        localStorage.setItem('ferrode.opening', '1');
      }, JSON.stringify({ main }));
    },
  });
  await check(getCode(p)).toHaveValue(main);
  await check(getMsg(p)).toContainText('まだ反映していません');
  await check(p.locator('#lanes li[data-name]'), '何も調べていない').toHaveCount(0);
  await check(getApply(p)).toHaveClass(DUE);
  await takeShot(p, 'held');
  await p.reload();
  await check(getMsg(p), '反映するまでは、開き直しても同じ').toContainText('まだ反映していません');
  await getCode(p).fill(`${main}\nb: x | nope`);
  await wait(p, 1600);
  await check(p.locator('#lanes li[data-name]'), '書いている間も調べない').toHaveCount(0);
  await getCode(p).fill(main);
  await getApply(p).click();
  await check(p.locator('#lanes li[data-name="a"]')).toBeVisible();
  await check.poll(() => p.evaluate(() => localStorage.getItem('ferrode.opening'))).toBeNull();
  await p.reload();
  await check(p.locator('#lanes li[data-name="a"]'), '次からは、ふだんどおり').toBeVisible();
});
