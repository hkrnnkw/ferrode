// メニューの AI の欄。つないだときだけ、AI の機能が出る
import { type Page } from '@playwright/test';
import { type Opening, check, fits, msg, shot, test } from './kit.ts';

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
    if (!body) return r.fulfill({ headers: cors, json: { data: [{ id: 'small' }, { id: 'large' }] } });
    if (body.model !== 'large') return r.fulfill({ status: 404, headers: cors });
    return r.fulfill({
      headers: { ...cors, 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: 'OK' }, finish_reason: 'stop' }] })}\n\n`,
    });
  });
  return calls;
}
const field = (p: Page, name: string) => p.locator('#ai label', { hasText: name }).locator('input, select');
const told = (p: Page) => p.locator('#ai output');
const magnets = (p: Page) => p.locator('#to-magnet');
const ready = async (open: (w: number, h: number, c: 'light' | 'dark', o?: Opening) => Promise<Page>, width = 1280) => {
  const p = await open(width, 860, 'light', { lang: 'en' });
  const calls = await serve(p);
  await p.click('#more');
  await p.click('#ai > button');
  return { p, calls };
};

test('使えるキーとモデルをつないだときだけ、AI の機能が出る', async ({ open }) => {
  const { p, calls } = await ready(open);
  await check(magnets(p)).toBeHidden();
  await field(p, 'Service').selectOption('OpenAI');
  await field(p, 'API key').fill('bad');
  await field(p, 'Model').fill('large');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('The API key was not accepted');
  await check(magnets(p), '通らないキー').toBeHidden();

  await field(p, 'API key').fill('good');
  await field(p, 'Model').fill('none');
  await check(p.locator('#models option'), '選べるモデル').toHaveCount(2);
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('The model was not found. Check its name');
  await check(magnets(p), 'ないモデル').toBeHidden();

  await field(p, 'Model').fill('large');
  await p.keyboard.press('Enter');
  await check(told(p)).toHaveText('Connected');
  await check(magnets(p)).toBeVisible();
  await check(p.locator('#ai > button')).toContainText('OpenAI: large');
  await shot(p, 'connected');
  check(new Set(calls.map(c => c[0])), '選んだ提供元にだけ送る').toEqual(new Set(['api.openai.com']));

  await p.reload();
  await check(magnets(p), '次に開いたとき').toBeVisible();
  await p.click('#more');
  await p.click('#ai > button');
  await p.click('#ai .off');
  await check(magnets(p), '外した後').toBeHidden();
  check(await p.evaluate(() => JSON.stringify(localStorage)), 'キーが残らない').not.toContain('good');
  await p.reload();
  await check(magnets(p)).toBeHidden();
});

test('提供元を変えたら、前のキーを送らない', async ({ open }) => {
  const { p, calls } = await ready(open);
  await field(p, 'Service').selectOption('OpenAI');
  await field(p, 'API key').fill('good');
  await field(p, 'Model').fill('large');
  await check.poll(() => calls.length).toBe(1);
  await field(p, 'Service').selectOption('Anthropic');
  await check(field(p, 'API key')).toHaveValue('');
  await check(field(p, 'Model')).toHaveValue('');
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
