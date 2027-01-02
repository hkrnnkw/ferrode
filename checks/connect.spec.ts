// メニューの AI の欄。つないだときだけ、AI の機能が出る
import { type Page } from '@playwright/test';
import { type Opening, W, check, code, fits, msg, shot, test } from './kit.ts';
import { circle, keep, line, seek, side, spark } from './magnet.ts';

/** OpenRouter の一覧のまね。キーがなくても見られる */
const OPEN = [
  { id: 'zed/fox-1', name: 'Zed: Fox 1', created: 1 },
  { id: 'zed/owl-1', name: 'Zed: Owl 1', created: 2 },
  { id: 'zed/fox-2', name: 'Zed: Fox 2', created: 3 },
  { id: 'abc/x', name: 'Abc: X', created: 3 },
];
/** 提供元のまね。キーが good のときだけ答える。頼まれたことは、送り先・キー・モデルの順で返る */
async function serve(p: Page): Promise<string[][]> {
  const calls: string[][] = [];
  await p.route(/^https:\/\//, async r => {
    const q = r.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const key = q.headers().authorization?.replace('Bearer ', '') ?? q.headers()['x-api-key'] ?? '';
    const good = key === 'good' || key.endsWith('-good');
    const body = q.postDataJSON() as { model: string } | null;
    const { host } = new URL(q.url());
    calls.push([host, key, body?.model ?? '']);
    if (host === 'openrouter.ai' && !body) return r.fulfill({ headers: cors, json: { data: OPEN } });
    if (!good) return r.fulfill({ status: 401, headers: cors });
    if (!body) return r.fulfill({ headers: cors, json: { data: [{ id: 'small' }, { id: 'large' }] } });
    if (body.model !== 'large') return r.fulfill({ status: 404, headers: cors });
    return r.fulfill({
      headers: { ...cors, 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: 'OK' }, finish_reason: 'stop' }] })}\n\n`,
    });
  });
  return calls;
}
const field = (p: Page, name: string) => p.locator('#ai label', { hasText: name }).locator('input, .choice');
const choose = async (p: Page, service: string) => {
  await field(p, 'Service').click();
  await item(p, service).click();
  await check(field(p, 'Service')).toHaveText(service);
};
const told = (p: Page) => p.locator('#ai output');
const stay = (p: Page) => p.locator('#ai .stay input');
/** ブラウザに残しているもの */
const left = (p: Page) => p.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie]));
/** メニューを開き、AI の欄を開く */
const unfold = async (p: Page) => {
  await p.click('#more');
  await p.click('#ai > button');
};
const join = async (p: Page, key: string) => {
  await choose(p, 'OpenAI');
  await field(p, 'API key').fill(key);
  await field(p, 'Model').fill('large');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('Connected');
};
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
  await choose(p, 'OpenAI');
  await field(p, 'API key').fill('bad');
  await field(p, 'Model').fill('large');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('The API key was not accepted');
  await check(star(p), '通らないキー').toBeHidden();

  await field(p, 'API key').fill('good');
  await field(p, 'Model').fill('none');
  await check(p.locator('#ai .arrow'), '選べるモデル').toBeVisible();
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('The model was not found. Check its name');
  await check(star(p), 'ないモデル').toBeHidden();

  await field(p, 'Model').fill('large');
  await stay(p).check();
  await field(p, 'Model').press('Enter');
  await check(told(p)).toHaveText('Connected');
  await check(star(p)).toBeVisible();
  await check(p.locator('#ai > button')).toContainText('OpenAI: large');
  await shot(p, 'connected');
  check(new Set(calls.map(c => c[0])), '選んだ提供元にだけ送る').toEqual(new Set(['api.openai.com']));

  await p.reload();
  await check(star(p), '次に開いたとき').toBeVisible();
  await p.click('#more');
  await p.click('#ai > button');
  await p.click('#ai .off');
  await check(star(p), '外した後').toBeHidden();
  await check(field(p, 'Model'), '前の候補').toHaveAttribute('placeholder', 'Choose a service to see the list');
  check(await left(p), 'キーが残らない').not.toContain('good');
  await check(stay(p)).not.toBeChecked();
  await p.reload();
  await check(star(p)).toBeHidden();
});

test('キーは、頼まなければどこにも書かず、読み込み直すと忘れる', async ({ open }) => {
  const { p } = await ready(open);
  await check(stay(p)).not.toBeChecked();
  await check(told(p)).toContainText('only until you close or reload this tab');
  await join(p, 'good');
  await check(star(p)).toBeVisible();
  check(await left(p)).not.toContain('good');
  await shot(p, 'not-saved');
  const [box, text] = await p.locator('#ai .stay').evaluate(l => {
    const r = document.createRange();
    r.selectNodeContents(l.lastChild ?? l);
    return [
      l.querySelector('input')?.getBoundingClientRect().toJSON(),
      r.getBoundingClientRect().toJSON(),
    ] as DOMRect[];
  });
  check(box.width, '四角い印').toBe(box.height);
  check(text.left, '印と文字が重ならない').toBeGreaterThan(box.right);
  check(text.height, '文字が折り返さない').toBeLessThan(20);

  await p.reload();
  await W(p, 700);
  await check(star(p)).toBeHidden();
  await unfold(p);
  await check(field(p, 'Service'), 'キーのほかは、選び直さなくてよい').toHaveText('OpenAI');
  await check(field(p, 'Model')).toHaveValue('large');
  await check(field(p, 'API key')).toHaveValue('');
  await check(p.locator('#ai .off'), 'もう外すものはない').toBeHidden();
  await field(p, 'API key').fill('good');
  await p.click('#ai .go-ai');
  await check(star(p)).toBeVisible();

  // つないだまま、保存するかどうかを変える
  await stay(p).check();
  check(await left(p)).toContain('good');
  await check(told(p)).toContainText('The key stays in this browser');
  await shot(p, 'saved');
  await stay(p).uncheck();
  check(await left(p)).not.toContain('good');
  await check(star(p), '保存をやめても、つながったまま').toBeVisible();
});

test('キーを保存するかどうかは、狭い画面でも選べる', async ({ open }) => {
  const p = await open(390, 860, 'dark', { lang: 'ja' });
  await unfold(p);
  await check(told(p)).toContainText('このタブを閉じるか読み込み直すまで');
  await p.locator('#ai .stay').click();
  await check(stay(p)).toBeChecked();
  await check(told(p)).toContainText('キーはこのブラウザに保存します');
  await p.keyboard.press('Space');
  await check(stay(p), 'キーボードでも').not.toBeChecked();
  await fits(p);
  await shot(p, 'narrow-stay');
});

test('保存できないブラウザでは、印を付けても保存したことにしない', async ({ open }) => {
  const { p } = await ready(open);
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error('full');
    };
  });
  await choose(p, 'OpenAI');
  await field(p, 'API key').fill('good');
  await field(p, 'Model').fill('large');
  await stay(p).check();
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('Connected, but this browser cannot save the key');
  await check(stay(p)).not.toBeChecked();
  await stay(p).click();
  await check(told(p), 'つないだ後').toHaveText('This browser cannot save the key');
  await check(stay(p)).not.toBeChecked();
  await check(star(p)).toBeVisible();
});

test('キーの要らないサーバーは、次に開いたときもつながっている', async ({ open }) => {
  const { p } = await ready(open);
  await p.route('http://localhost:11434/**', r =>
    r.fulfill({
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      body: r.request().postData() ? 'data: {"choices":[{"delta":{"content":"OK"}}]}\n\n' : '{"data":[]}',
    }),
  );
  await choose(p, 'Other');
  await field(p, 'Address').fill('http://localhost:11434/v1');
  await field(p, 'Model').fill('small');
  await p.click('#ai .go-ai');
  await check(star(p)).toBeVisible();
  await p.reload();
  await check(star(p)).toBeVisible();
});

test('提供元を変えたら、前のキーを送らない', async ({ open }) => {
  const { p, calls } = await ready(open);
  await choose(p, 'OpenAI');
  await field(p, 'API key').fill('good');
  await field(p, 'Model').fill('large');
  await check.poll(() => calls.length).toBe(1);
  await choose(p, 'Anthropic');
  await check(field(p, 'API key')).toHaveValue('');
  await check(field(p, 'Model')).toHaveValue('');
  await p.waitForTimeout(300);
  check(calls.map(c => c[0])).toEqual(['api.openai.com']);
});

test('自分のサーバーは、安全なアドレスだけ', async ({ open }) => {
  const { p, calls } = await ready(open, 390);
  await check(field(p, 'Address')).toBeHidden();
  await choose(p, 'Other');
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
  await choose(p, 'OpenAI');
  await check(field(p, 'API key'), '先に書いたキーは残す').toHaveValue('good');
  await check(p.locator('#ai .arrow')).toBeVisible();
  check(calls.map(c => c[0])).toEqual(['api.openai.com']);
});

test('ほかの提供元のキーは送らずに知らせ、正しい提供元を選び直せばそのまま使える', async ({ open }) => {
  const { p, calls } = await ready(open);
  const key = 'sk-ant-good';
  await field(p, 'API key').fill(key);
  await field(p, 'API key').blur();
  await check(told(p), '提供元を選ぶ前').toContainText('The key stays');
  await choose(p, 'OpenRouter');
  await check(told(p)).toHaveText('This looks like a key for Anthropic, so it was not sent to OpenRouter');
  await check(field(p, 'Model'), 'キーの要らない候補は出す').toHaveAttribute('placeholder', 'Choose or type a name');
  await field(p, 'Model').fill('ow');
  await check(told(p), '名前を書いても、知らせは消えない').toHaveClass('bad');
  await shot(p, 'stray');
  await choose(p, 'OpenAI');
  await check(field(p, 'API key'), 'どちらのものでもなければ、残さない').toHaveValue('');
  await check(told(p)).toContainText('The key stays');
  await field(p, 'API key').fill(key);
  await field(p, 'Model').fill('large');
  await check(told(p)).toHaveText('This looks like a key for Anthropic, so it was not sent to OpenAI');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('This looks like a key for Anthropic, so it was not sent to OpenAI');
  check(calls, 'どこにも送っていない').toEqual([['openrouter.ai', '', '']]);

  await choose(p, 'Anthropic');
  await check(field(p, 'API key')).toHaveValue(key);
  await check(field(p, 'Model')).toHaveAttribute('placeholder', 'Choose or type a name');
  check(calls.slice(1)).toEqual([['api.anthropic.com', key, '']]);
});

test('Other では、Connect を押すまでキーを送らない', async ({ open }) => {
  const { p, calls } = await ready(open);
  await choose(p, 'Other');
  await field(p, 'API key').fill('good');
  await field(p, 'Address').fill('https://typo.example/v1');
  await field(p, 'Address').blur();
  await check.poll(() => calls, '打ち間違えた相手').toEqual([['typo.example', '', '']]);
  await field(p, 'Address').fill('https://own.example/v1');
  await field(p, 'API key').fill('good');
  await field(p, 'Model').fill('large');
  await check.poll(() => calls.length).toBe(3);
  check(calls.filter(c => c[1])).toEqual([]);
  await check(p.locator('#ai .arrow'), 'まだ候補はない').toBeHidden();
  await stay(p).check();
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('Connected');
  await check(p.locator('#ai .arrow'), 'つないだ後は候補が出る').toBeVisible();
  check(new Set(calls.filter(c => c[1]).map(c => c[0]))).toEqual(new Set(['own.example']));

  await p.reload();
  await p.click('#more');
  await p.click('#ai > button');
  await check(p.locator('#ai .arrow'), '次に開いたとき').toBeVisible();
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
  await choose(p, 'OpenAI');
  await field(p, 'API key').fill('good');
  await field(p, 'Model').fill('large');
  await p.click('#ai .go-ai');
  await choose(p, 'Anthropic');
  await p.waitForTimeout(900);
  await check(star(p)).toBeHidden();
  await check(told(p)).toContainText('The key stays');
  await check(p.locator('#ai .arrow'), '前の提供元のモデル').toBeHidden();
  await check(p.locator('#ai .go-ai')).toBeEnabled();
});

test('ほかのタブで外したら、こちらでも外れ、キーは戻らない', async ({ open }) => {
  const { p } = await ready(open);
  await stay(p).check();
  await join(p, 'good');
  await check(star(p)).toBeVisible();
  const q = await p.context().newPage();
  await q.goto(p.url());
  await check(star(q)).toBeVisible();
  await unfold(q);
  await stay(q).uncheck();
  await check(stay(p), '保存をやめた').not.toBeChecked();
  await check(star(p), '閉じるまでは使える').toBeVisible();
  check(await left(p)).not.toContain('good');
  await q.click('#ai .off');
  await check(star(p)).toBeHidden();
  await check(field(p, 'API key')).toHaveValue('');
  check(await p.evaluate(() => localStorage.getItem('ferrode.ai'))).toBeNull();
});

test('このタブだけのキーは、ほかのタブでつないでも替わらない', async ({ open }) => {
  const { p } = await ready(open);
  await join(p, 'sk-one-good');
  const q = await p.context().newPage();
  await serve(q);
  await q.goto(p.url());
  await unfold(q);
  await check(field(q, 'API key'), 'ほかのタブには渡さない').toHaveValue('');
  await stay(q).check();
  await join(q, 'sk-two-good');
  await q.waitForTimeout(300);
  await check(field(p, 'API key')).toHaveValue('sk-one-good');
  await check(stay(p)).not.toBeChecked();
  check(await left(p)).not.toContain('sk-one-good');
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
  if (!(await field(p, 'Model').isVisible())) await p.click('#more');
  await field(p, 'Model').focus();
  await p.keyboard.type('abc');
  await p.keyboard.press('Control+z');
  await check(field(p, 'Model')).not.toHaveValue('abc');
  await check(p.locator('#code')).toHaveValue(src);
});

test('どの欄からでも書けて、分かったところから候補が出る', async ({ open }) => {
  const { p } = await ready(open);
  const model = field(p, 'Model');
  await check(model).toHaveAttribute('placeholder', 'Choose a service to see the list');
  await model.fill('large');
  await field(p, 'API key').fill('good');
  await choose(p, 'OpenAI');
  await check(model, '先に書いた名前').toHaveValue('large');
  await check(p.locator('#ai .arrow')).toBeVisible();
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('Connected');
});

/** 見えている候補。選んでいる所に > を付ける */
const shown = (p: Page) =>
  p
    .locator('.nest:popover-open > li')
    .evaluateAll(l => l.map(li => (li.ariaSelected ? '> ' : '') + li.querySelector('span')?.textContent));
const item = (p: Page, name: string) => p.locator('.nest li', { has: p.locator(`:scope > span:text-is("${name}")`) });
/** OpenRouter を選び、候補が来るのを待つ */
const offered = async (open: Parameters<typeof ready>[0], width?: number) => {
  const { p, calls } = await ready(open, width);
  await choose(p, 'OpenRouter');
  await check(p.locator('#ai .arrow')).toBeVisible();
  return { p, calls, model: field(p, 'Model') };
};

test('キーの要らない一覧は、提供元を選べば出る', async ({ open }) => {
  const { p, calls } = await ready(open);
  const model = field(p, 'Model');
  await choose(p, 'OpenAI');
  await check(model).toHaveAttribute('placeholder', 'Enter the key to see the list');
  await check(p.locator('#ai .arrow'), '候補がないのに、選べる印を出さない').toBeHidden();
  check(calls, 'キーを入れる前').toEqual([]);
  await choose(p, 'OpenRouter');
  await check(model).toHaveAttribute('placeholder', 'Choose or type a name');
  check(calls).toEqual([['openrouter.ai', '', '']]);
});

test('候補は入れ子。マウスを重ねれば横へ開き、押せば欄に入る', async ({ open }) => {
  const { p, model } = await offered(open);
  await model.click();
  check(await shown(p)).toEqual(['Abc', 'Zed']);
  await item(p, 'Zed').hover();
  await item(p, 'Fox').hover();
  check(await shown(p)).toEqual(['Abc', 'Zed', '> Fox', 'Fox 2', 'Fox 1', 'Owl 1']);
  await shot(p, 'nested');
  await item(p, 'Abc').hover();
  await check.poll(() => shown(p), 'ほかへ移れば閉じる').toEqual(['> Abc', 'X', 'Zed']);
  await item(p, 'Zed').hover();
  await item(p, 'Fox').hover();
  await item(p, 'Fox 1').click();
  await check(model).toHaveValue('zed/fox-1');
  check(await shown(p), '選んだ後').toEqual([]);
  await p.click('#ai .arrow');
  await check(item(p, 'Zed'), 'いまのものへ至る道').toHaveAttribute('aria-current', 'true');
  await p.mouse.click(300, 600);
  check(await shown(p), 'ほかを押した後').toEqual([]);
});

test('横の続きへ斜めに向かう間は、途中の項目を開かない', async ({ open }) => {
  const { p, model } = await offered(open);
  await model.click();
  await item(p, 'Abc').hover();
  const from = (await item(p, 'Abc').boundingBox())!;
  const to = (await item(p, 'X').boundingBox())!;
  const way = Math.sign(to.x - from.x);
  const [x, y] = [from.x + from.width / 2, from.y + from.height - 4];
  await p.mouse.move(x, y);
  await p.mouse.move(x + way * 12, y + 12, { steps: 3 }); // 隣の Zed に入る
  check(await shown(p)).toEqual(['> Abc', 'X', 'Zed']);
  await check.poll(() => shown(p), 'そこで止まれば開く').toEqual(['Abc', '> Zed', 'Fox', 'Owl 1']);
});

test('Service も同じ一覧から選ぶ。入れ子はない', async ({ open }) => {
  const { p, calls } = await ready(open);
  const service = field(p, 'Service');
  const press = async (...keys: string[]) => {
    for (const k of keys) await p.keyboard.press(k);
    return shown(p);
  };
  const all = ['Anthropic', 'OpenAI', 'Google', 'OpenRouter', 'Other'];
  const at = (name: string) => all.map(x => (x === name ? `> ${x}` : x));
  await service.click();
  check(await shown(p)).toEqual(all);
  await shot(p, 'service');
  const [a, b] = [(await service.boundingBox())!, (await p.locator('#service-nest').boundingBox())!];
  check([b.x, b.width], '欄と同じ幅').toEqual([a.x, a.width]);
  await service.click();
  check(await shown(p), 'もう一度押せば閉じる').toEqual([]);

  check(await press('ArrowDown')).toEqual(at('Anthropic'));
  check(await press('o'), '頭文字で移る').toEqual(at('OpenAI'));
  check(await press('o')).toEqual(at('OpenRouter'));
  check(await press('Escape')).toEqual([]);
  await check(service, 'まだ選んでいない').toHaveText('Choose');
  check(await press('Enter', 'g', 'Enter')).toEqual([]);
  await check(service).toHaveText('Google');
  check(await press('Space'), 'いまのものから始まる').toEqual(at('Google'));
  check(await press('ArrowUp', 'Space')).toEqual([]);
  await check(service).toHaveText('OpenAI');
  await check(service).toBeFocused();
  await service.click();
  await field(p, 'Model').click();
  check(await shown(p), 'ほかの欄へ移れば閉じる').toEqual([]);
  check(calls).toEqual([]);
});

test('Service を選ばずに Connect を押したら、選ぶところへ戻す', async ({ open }) => {
  const { p, calls } = await ready(open);
  await field(p, 'API key').fill('good');
  await field(p, 'Model').fill('large');
  await p.keyboard.press('Enter');
  await check(told(p)).toHaveText('Choose a service');
  await check(field(p, 'Service')).toBeFocused();
  check(calls).toEqual([]);
  await choose(p, 'OpenAI');
  await check(told(p), '選べば消える').not.toHaveText('Choose a service');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('Connected');
});

test('候補は、キーボードだけでも選べる。欄にはいつでも書ける', async ({ open }) => {
  const { p, model } = await offered(open);
  const press = async (...keys: string[]) => {
    for (const k of keys) await p.keyboard.press(k);
    return shown(p);
  };
  await model.focus();
  check(await shown(p), '焦点だけでは開かない').toEqual([]);
  check(await press('ArrowDown')).toEqual(['> Abc', 'Zed']);
  check(await press('ArrowUp'), '端からは反対の端へ').toEqual(['Abc', '> Zed']);
  check(await press('ArrowRight', 'ArrowRight')).toEqual(['Abc', 'Zed', 'Fox', '> Fox 2', 'Fox 1', 'Owl 1']);
  check(await press('ArrowLeft')).toEqual(['Abc', 'Zed', '> Fox', 'Owl 1']);
  check(await press('Escape')).toEqual([]);
  await check(model, 'メニューは閉じない').toBeFocused();
  await press('ArrowDown', 'ArrowDown', 'Enter', 'ArrowRight', 'ArrowDown', 'Enter');
  await check(model).toHaveValue('zed/fox-1');

  await model.fill('');
  check(await shown(p), '空にすれば、入れ子に戻る').toEqual(['Abc', 'Zed']);
  await p.keyboard.type('zed 1');
  check(await shown(p), '打てば、合うものだけ').toEqual(['Fox 1', 'Owl 1']);
  check(await press('ArrowDown', 'ArrowDown', 'Enter')).toEqual([]);
  await check(model).toHaveValue('zed/owl-1');
  await model.fill('large');
  check(await shown(p), '合うものがなければ閉じる').toEqual([]);
  await field(p, 'API key').fill('good');
  await model.focus();
  await p.keyboard.press('Enter');
  await check(told(p), '選んでいないときの Enter は、つなぐ').toHaveText('Connected');
});

test('狭い画面では、続きを重ねて開く。指で押しても選べる', async ({ open }) => {
  const { p, model } = await offered(open, 390);
  const tap = (x: ReturnType<Page['locator']>) =>
    x.evaluate(e => {
      for (const type of ['pointerdown', 'click'])
        e.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', bubbles: true, cancelable: true }));
    });
  await tap(p.locator('#ai .arrow'));
  await check(model, '文字を打つ用意は出さない').not.toBeFocused();
  await tap(item(p, 'Zed'));
  await tap(item(p, 'Fox'));
  check(await shown(p)).toEqual(['Abc', 'Zed', '> Fox', 'Fox 2', 'Fox 1', 'Owl 1']);
  await fits(p);
  for (const b of await p.locator('.nest:popover-open').all()) {
    const { x, y, width, height } = (await b.boundingBox())!;
    check(x >= 0 && y >= 0 && x + width <= 390 && y + height <= 860, '画面の中').toBe(true);
  }
  await shot(p, 'nested-narrow');
  await tap(item(p, 'Fox'));
  check(await shown(p), 'もう一度押せば閉じる').toEqual(['Abc', 'Zed', '> Fox', 'Owl 1']);
  await tap(item(p, 'Owl 1'));
  await check(model).toHaveValue('zed/owl-1');
  await tap(p.locator('#ai .arrow'));
  await tap(p.locator('#ai output'));
  check(await shown(p), '外を押した後').toEqual([]);
});

test('長い候補でも、選んでいる所が見えている', async ({ open }) => {
  const { p } = await ready(open);
  const data = Array.from({ length: 60 }, (_, i) => ({ id: `m${i}/a`, name: `M${String(i).padStart(2, '0')}: A` }));
  await p.route('https://openrouter.ai/**', r =>
    r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { data } }),
  );
  await choose(p, 'OpenRouter');
  await p.click('#ai .arrow');
  for (let i = 0; i < 41; i++) await p.keyboard.press('ArrowDown');
  await check(item(p, 'M40')).toHaveAttribute('aria-selected', 'true');
  await check(item(p, 'M40')).toBeInViewport({ ratio: 1 });
  await item(p, 'M38').hover();
  await check(item(p, 'M38'), 'マウスに替えても、巻き戻らない').toBeInViewport({ ratio: 1 });
  await check(item(p, 'M38').locator('.nest')).toBeVisible();
});

test('候補が取れなければ知らせる。名前を書けばつながる', async ({ open }) => {
  const p = await open(1280, 860, 'dark', { lang: 'ja' });
  await serve(p);
  await p.route('**/v1/models', r => r.abort());
  await p.click('#more');
  await p.click('#ai > button');
  const model = field(p, 'Model');
  await check(model).toHaveAttribute('placeholder', '提供元を選ぶと、候補が出ます');
  await choose(p, 'OpenAI');
  await field(p, 'API key').fill('good');
  await field(p, 'API key').blur();
  await check(told(p)).toHaveText('候補を取れませんでした。名前を書けば、そのまま使えます');
  await shot(p, 'failed');
  await model.fill('large');
  await p.click('#ai .go-ai');
  await check(told(p)).toHaveText('つながりました');
});
