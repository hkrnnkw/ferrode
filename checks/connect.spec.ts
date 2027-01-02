// メニューの AI の欄。つないだときだけ、AI の機能が出る
import { type Page } from '@playwright/test';
import { type Opening, W, check, code, fits, msg, shot, test } from './kit.ts';
import { circle, keep, line, seek, side, spark } from './magnet.ts';

/** 提供元が返す一覧のまね。お勧めになるのは gpt-9-sol */
const LISTS: Record<string, object[] | undefined> = {
  'api.openai.com': [
    { id: 'gpt-8-sol', created: 1 },
    { id: 'gpt-9-sol', created: 2 },
    { id: 'gpt-9-astra', created: 3 },
    { id: 'tts-9', created: 4 },
  ],
  'openrouter.ai': [
    { id: 'zed/one', name: 'Zed: One', created: 1 },
    { id: 'zed/two', name: 'Zed: Two', created: 2 },
    { id: 'abc/long', name: 'Abc: A model with a very long name for a small field', created: 3 },
  ],
};
/** 提供元のまね。キーが good のときだけ答える。頼まれたことは、送り先・キー・モデルの順で返る */
async function serve(p: Page): Promise<string[][]> {
  const calls: string[][] = [];
  await p.route(/^https:\/\//, async r => {
    const q = r.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const key = q.headers().authorization?.replace('Bearer ', '') ?? q.headers()['x-api-key'] ?? '';
    const body = q.postDataJSON() as { model: string } | null;
    calls.push([new URL(q.url()).host, key, body?.model ?? '']);
    if (key !== 'good') return r.fulfill({ status: 401, headers: cors });
    if (!body) return r.fulfill({ headers: cors, json: { data: LISTS[new URL(q.url()).host] ?? [] } });
    if (!['gpt-9-sol', 'gpt-9-astra', 'large'].includes(body.model)) return r.fulfill({ status: 404, headers: cors });
    return r.fulfill({
      headers: { ...cors, 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: 'OK' }, finish_reason: 'stop' }] })}\n\n`,
    });
  });
  return calls;
}
const field = (p: Page, name: string) =>
  p.locator('#ai label', { hasText: new RegExp(`^${name}`) }).locator(':is(input, select):not([hidden])');
const told = (p: Page) => p.locator('#ai output');
/** トラックの横の星。AI に頼めるときだけ出る */
const star = (p: Page) => spark(p, 'kick');
const ready = async (open: (w: number, h: number, c: 'light' | 'dark', o?: Opening) => Promise<Page>, width = 1280) => {
  const p = await open(width, 860, 'light', { lang: 'en' });
  const calls = await serve(p);
  await p.click('#more');
  await p.click('#ai > button');
  return { p, calls };
};

test('使えるキーとモデルをつないだときだけ、AI の機能が出る', async ({ open }) => {
  const { p, calls } = await ready(open);
  await check(star(p)).toBeHidden();
  await field(p, 'Service').selectOption('OpenAI');
  await field(p, 'API key').fill('bad');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('The API key was not accepted');
  await check(star(p), '通らないキー').toBeHidden();

  await field(p, 'API key').fill('good');
  await field(p, 'API key').blur();
  await check(field(p, 'Model'), 'お勧めを選んでおく').toHaveValue('gpt-9-sol');
  await field(p, 'Model').selectOption('Type a name');
  await check(field(p, 'Model'), 'そのまま書ける').toBeFocused();
  await check(field(p, 'Model'), '読み上げの名前').toHaveAccessibleName('Model');
  await p.keyboard.type('none');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('The model was not found. Check its name');
  await check(star(p), 'ないモデル').toBeHidden();

  await field(p, 'Model').fill('');
  await field(p, 'Model').blur();
  await check(field(p, 'Model'), '空にすると、一覧へ戻る').toHaveValue('gpt-9-sol');
  await field(p, 'Model').selectOption('gpt-9-astra');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('Connected');
  await check(star(p)).toBeVisible();
  await check(p.locator('#ai > button')).toContainText('OpenAI: gpt-9-astra');
  await shot(p, 'connected');
  check(new Set(calls.map(c => c[0])), '選んだ提供元にだけ送る').toEqual(new Set(['api.openai.com']));

  await p.reload();
  await check(star(p), '次に開いたとき').toBeVisible();
  await p.click('#more');
  await p.click('#ai > button');
  await check(field(p, 'Model'), '選んだものが残る').toHaveValue('gpt-9-astra');
  await p.click('#ai .off');
  await check(star(p), '外した後').toBeHidden();
  await check(field(p, 'Model'), '外した後').toBeDisabled();
  check(await p.evaluate(() => JSON.stringify(localStorage)), 'キーが残らない').not.toContain('good');
  await p.reload();
  await check(star(p)).toBeHidden();
});

test('提供元を変えたら、前のキーを送らない', async ({ open }) => {
  const { p, calls } = await ready(open);
  await field(p, 'Service').selectOption('OpenAI');
  await field(p, 'API key').fill('good');
  await field(p, 'API key').blur();
  await check.poll(() => calls.length).toBe(1);
  await field(p, 'Service').selectOption('Anthropic');
  await check(field(p, 'API key')).toHaveValue('');
  await check(field(p, 'Model')).toHaveValue('');
  await check(field(p, 'Model')).toBeDisabled();
  await p.waitForTimeout(300);
  check(calls.map(c => c[0])).toEqual(['api.openai.com']);
});

test('自分のサーバーは、安全なアドレスだけ', async ({ open }) => {
  const { p, calls } = await ready(open, 390);
  await check(field(p, 'Address')).toBeHidden();
  await field(p, 'Service').selectOption('Other');
  await field(p, 'Address').fill('http://example.com/v1');
  await field(p, 'API key').fill('good');
  await field(p, 'Model').fill('large');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('The address must start with https://, or be on this computer');
  check(calls).toEqual([]);
  await field(p, 'Address').fill('https://example.com/v1');
  await field(p, 'Address').blur();
  await check(field(p, 'API key'), 'ほかのサーバーへ、前のキーを送らない').toHaveValue('');
  check(calls.filter(c => c[1])).toEqual([]);
  await field(p, 'API key').fill('good');
  await field(p, 'Model').fill('large');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('Connected');
  await fits(p);
  await shot(p, 'narrow');
});

test('つないでいなければ、Ctrl+K で設定へ案内する', async ({ open }) => {
  const p = await open(1280, 860, 'dark', { lang: 'ja' });
  await p.click('#code');
  await p.keyboard.press('Control+k');
  await check(msg(p)).toHaveText('先に、自分の API キーとモデルをつないでください');
  await check(field(p, 'Service')).toBeFocused();
  await shot(p, 'dark');
  await p.keyboard.press('Control+k'); // 開いたままもう一度押しても、誤りにならない
  await check(field(p, 'Service')).toBeVisible();
});

for (const [width, height] of [
  [1280, 860],
  [390, 780],
])
  test(`つないでいなくても、磁石で音を変えて残せる(${width})`, async ({ open }) => {
    const p = await open(width, height, 'light', { lang: 'en' });
    const was = await code(p).inputValue();
    await check(p.locator('#to-magnet'), '切り替えはいつも出ている').toBeVisible();
    await check(star(p)).toBeHidden();
    await fits(p);
    await p.click('#to-magnet');
    await side(p, 'up').click();
    await W(p, 800);
    await check(line(p)).toHaveText(/density 0\.\d+/);
    await shot(p, `alone-${width}`);
    await keep(p).click();
    await check(code(p), 'Keep で文字に残る').toHaveValue(/density 0\.\d+/);
    await p.keyboard.press('Control+z');
    await check(code(p)).toHaveValue(was);

    const invited = async (from: string) => {
      await check(msg(p), from).toHaveText('Connect with your own API key and model first');
      await check(field(p, 'Service'), from).toBeFocused();
      await p.keyboard.press('Escape');
      await check(p.locator('#menu'), from).toBeHidden();
      await check(p.locator('#magnet'), from).toBeVisible();
    };
    await seek(p).click();
    await invited('Takes');
    await circle(p).focus();
    await p.keyboard.press('Enter');
    await invited('円の上で Enter');
    await p.click('#magnet .tabs .part');
    await p.locator('#magnet .chips button').first().click();
    await invited('新しいパート');

    await circle(p).focus();
    await p.keyboard.press('Escape');
    await check(p.locator('#score'), '譜面へ戻る').toBeVisible();
    await check(p.locator('#to-magnet'), '隠れた星の代わりに').toBeFocused();
  });

test('相手を選ぶまで、キーをどこにも送らない', async ({ open }) => {
  const { p, calls } = await ready(open);
  await field(p, 'API key').fill('good');
  await field(p, 'API key').blur();
  await p.waitForTimeout(200);
  check(calls).toEqual([]);
  await field(p, 'Service').selectOption('OpenAI');
  await check(field(p, 'API key'), '先に書いたキーは残す').toHaveValue('good');
  await check(field(p, 'Model')).toHaveValue('gpt-9-sol');
  check(calls.map(c => c[0])).toEqual(['api.openai.com']);
});

test('確かめている間に書き換えたら、前の結果は使わない', async ({ open }) => {
  const { p } = await ready(open);
  await p.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (u, o) => {
      const r = await real(u, { ...o, signal: null });
      await new Promise(done => setTimeout(done, 400));
      return r;
    };
  });
  await field(p, 'Service').selectOption('OpenAI');
  await field(p, 'API key').fill('good');
  await p.click('#ai .go-ai');
  await field(p, 'Service').selectOption('Anthropic');
  await p.waitForTimeout(900);
  await check(star(p)).toBeHidden();
  await check(told(p)).toContainText('The key stays');
  await check(field(p, 'Model'), '前の提供元のモデル').toHaveText('Enter the API key first');
  await check(p.locator('#ai .go-ai')).toBeEnabled();
});

test('ほかのタブで外したら、こちらでも外れ、キーは戻らない', async ({ open }) => {
  const { p } = await ready(open);
  await field(p, 'Service').selectOption('OpenAI');
  await field(p, 'API key').fill('good');
  await p.click('#ai .go-ai');
  await check(star(p)).toBeVisible();
  const q = await p.context().newPage();
  await q.goto(p.url());
  await check(star(q)).toBeVisible();
  await q.click('#more');
  await q.click('#ai > button');
  await q.click('#ai .off');
  await check(star(p)).toBeHidden();
  await check(field(p, 'API key')).toHaveValue('');
  check(await p.evaluate(() => localStorage.getItem('ferrode.ai'))).toBeNull();
});

test('欄の中の Ctrl+Z は、曲を戻さない', async ({ open }) => {
  const { p } = await ready(open);
  await p.locator('#code').evaluate((c: HTMLTextAreaElement) => {
    c.focus();
    c.setSelectionRange(0, 0);
  });
  await p.keyboard.type('# mine');
  await p.keyboard.press('Control+Enter');
  const src = await p.locator('#code').inputValue();
  if (!(await field(p, 'API key').isVisible())) await p.click('#more');
  await field(p, 'API key').focus();
  await p.keyboard.type('abc');
  await p.keyboard.press('Control+z');
  await check(field(p, 'API key')).not.toHaveValue('abc');
  await check(p.locator('#code')).toHaveValue(src);
});

test('キーを入れるだけで、モデルを選ばなくてもつながる', async ({ open }) => {
  const { p } = await ready(open);
  await check(field(p, 'Model')).toBeDisabled();
  await check(field(p, 'Model')).toHaveText('Choose a service first');
  await field(p, 'Service').selectOption('OpenAI');
  await check(field(p, 'Model')).toHaveText('Enter the API key first');
  await shot(p, 'waiting');
  await field(p, 'API key').focus();
  await p.keyboard.type('good');
  await p.keyboard.press('Enter');
  await check(told(p)).toHaveText('Connected');
  await check(p.locator('#ai > button')).toContainText('OpenAI: gpt-9-sol');
  check(await field(p, 'Model').locator('option').allTextContents(), '使えないものは出ない').toEqual([
    'gpt-9-sol',
    'gpt-9-astra',
    'gpt-9-sol',
    'gpt-8-sol',
    'Type a name',
  ]);
  await shot(p, 'picked');
});

test('キーを書いてから、まだ押せない Model を押しても、一覧が出る', async ({ open }) => {
  const { p } = await ready(open);
  await field(p, 'Service').selectOption('OpenAI');
  await field(p, 'API key').focus();
  await p.keyboard.type('good');
  await field(p, 'Model').click({ force: true });
  await check(field(p, 'Model')).toHaveValue('gpt-9-sol');
});

test('お勧めがなければ選んでもらい、会社ごとに並べる', async ({ open }) => {
  const { p } = await ready(open, 390);
  await field(p, 'Service').selectOption('OpenRouter');
  await field(p, 'API key').fill('good');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('Choose a model');
  await check(field(p, 'Model')).toHaveValue('');
  check(
    await field(p, 'Model')
      .locator('optgroup')
      .evaluateAll(l => l.map(g => (g as HTMLOptGroupElement).label)),
  ).toEqual(['Abc', 'Zed', 'Not listed']);
  await field(p, 'Model').selectOption('abc/long');
  await fits(p);
  await shot(p, 'long');
});

test('一覧が取れなければ、名前を書いてつなぐ', async ({ open }) => {
  const p = await open(1280, 860, 'dark', { lang: 'ja' });
  await serve(p);
  await p.route('**/v1/models', r => r.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' } }));
  await p.click('#more');
  await p.click('#ai > button');
  await field(p, 'Service').selectOption('OpenAI');
  await field(p, 'API key').fill('good');
  await field(p, 'API key').blur();
  await check(told(p)).toHaveText('モデルの一覧を取れませんでした。提供元が API で使っている名前を書いてください');
  await check(field(p, 'Model')).toHaveAttribute('placeholder', 'model-name');
  await shot(p, 'by-hand');
  await p.route('**/v1/models', r => r.abort());
  await field(p, 'API key').fill('good2');
  await field(p, 'API key').blur();
  await check(told(p)).toHaveText('サービスにつながりませんでした');
  await field(p, 'API key').fill('good');
  await field(p, 'API key').blur();
  await check(told(p), 'もう一度試した後').toHaveText('サービスにつながりませんでした');
  await field(p, 'Model').fill('large');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('つながりました');
});

test('前に書いたモデルが一覧になくても、そのまま使える', async ({ open }) => {
  const kept = { service: 'openai', base: '', key: 'good', model: 'large', on: true };
  const p = await open(1280, 860, 'light', {
    lang: 'en',
    before: async q => {
      await q.addInitScript(s => localStorage.setItem('ferrode.ai', s), JSON.stringify(kept));
    },
  });
  await serve(p);
  await p.click('#more');
  await p.click('#ai > button');
  await check(field(p, 'Model')).toBeEnabled();
  await check(field(p, 'Model')).toHaveValue('large');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('Connected');
});
