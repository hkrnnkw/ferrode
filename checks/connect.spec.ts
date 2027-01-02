// メニューの AI の欄。つないだときだけ、AI の機能が出る
import { type Page } from '@playwright/test';
import { type Opening, wait, check, getCode, checkFit, getMsg, takeShot, test } from './kit.ts';
import { getCircle, getKeep, getLine, getSeek, getSide, lift, enter } from './magnet.ts';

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
const getField = (p: Page, name: string) => p.locator('#ai label', { hasText: name }).locator('input, .choice');
const choose = async (p: Page, service: string) => {
  await getField(p, 'Service').click();
  await getItem(p, service).click();
  await check(getField(p, 'Service')).toHaveText(service);
};
const getTold = (p: Page) => p.locator('#ai output');
/** ブラウザに残しているもの */
const readLeft = (p: Page) => p.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie]));
/** メニューを開き、AI の欄を開く */
const unfold = async (p: Page) => {
  await p.click('#more');
  await p.click('#ai > button');
};
const join = async (p: Page, key: string) => {
  await choose(p, 'OpenAI');
  await getField(p, 'API key').fill(key);
  await getField(p, 'Model').fill('large');
  await p.click('#ai .go-ai');
  await check(getTold(p)).toHaveText('Connected');
};
/** 新しいパートを頼むボタン。AI に頼めるときだけ出る */
const getStar = (p: Page) => p.locator('#lanes .out .part');
const openReady = async (
  open: (w: number, h: number, c: 'light' | 'dark', o?: Opening) => Promise<Page>,
  width = 1280,
) => {
  const p = await open(width, 860, 'light', { lang: 'en' });
  const calls = await serve(p);
  await p.click('#more');
  await p.click('#ai > button');
  return { p, calls };
};

test('使えるキーとモデルをつないだときだけ、AI の機能が出る', async ({ open }) => {
  const { p, calls } = await openReady(open);
  await check(getStar(p)).toBeHidden();
  await choose(p, 'OpenAI');
  await getField(p, 'API key').fill('bad');
  await getField(p, 'Model').fill('large');
  await p.click('#ai .go-ai');
  await check(getTold(p)).toHaveText('The API key was not accepted');
  await check(getStar(p), '通らないキー').toBeHidden();

  await getField(p, 'API key').fill('good');
  await getField(p, 'Model').fill('none');
  await check(p.locator('#ai .arrow'), '選べるモデル').toBeVisible();
  await p.click('#ai .go-ai');
  await check(getTold(p)).toHaveText('The model was not found. Check its name');
  await check(getStar(p), 'ないモデル').toBeHidden();

  await getField(p, 'Model').fill('large');
  await getField(p, 'Model').press('Enter');
  await check(getTold(p)).toHaveText('Connected');
  await check(getStar(p)).toBeVisible();
  await check(p.locator('#ai > button')).toContainText('OpenAI: large');
  await takeShot(p, 'connected');
  check(new Set(calls.map(c => c[0])), '選んだ提供元にだけ送る').toEqual(new Set(['api.openai.com']));

  await p.click('#ai .off');
  await check(getStar(p), '外した後').toBeHidden();
  await check(getField(p, 'API key')).toHaveValue('');
  await check(getField(p, 'Model'), '前の候補').toHaveAttribute('placeholder', 'Choose a service to see the list');
  check(await readLeft(p), 'キーが残らない').not.toContain('good');
  await p.reload();
  await check(getStar(p)).toBeHidden();
});

/** アプリが AI を貸す公開先のまね。頼まれたことが返る */
const lend = async (p: Page, reply: () => { status?: number; body: string; contentType?: string }) => {
  const asked: { src: string; name?: string; wish?: string }[] = [];
  await p.route('**/api/takes', r => {
    const q = r.request();
    if (q.method() === 'GET') return r.fulfill({ json: { model: 'free-1' } });
    asked.push(q.postDataJSON());
    return r.fulfill(reply());
  });
  return asked;
};
const TAKE = { note: 'more kicks', code: 'kick: x.x. x... x.x. x... | bd' };
const answer = `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(TAKE) }, finish_reason: 'stop' }] })}\n\n`;

test('何もつながなければアプリの AI に頼み、自分のキーをつなげばそちらに頼む', async ({ open }) => {
  const asked: { src: string; name?: string; wish?: string }[][] = [];
  const replies = [{ body: answer, contentType: 'text/event-stream' }];
  const p = await open(1280, 860, 'light', {
    lang: 'en',
    host: 'ferrode.localhost',
    prepare: async p => void asked.push(await lend(p, () => replies.at(-1)!)),
  });
  const calls = await serve(p);
  await check(getStar(p), '設定しなくても使える').toBeVisible();
  const src = await getCode(p).inputValue();
  await lift(p, 'kick').click();
  await getSeek(p).click();
  await check(p.locator('#magnet .tag')).toHaveCount(1);
  check(asked[0].map(a => [a.src, a.name])).toEqual([[src, 'kick']]);

  replies.push({ status: 429, body: '{"error":"yours"}', contentType: 'application/json' } as never);
  await getSeek(p).click();
  await check(getMsg(p), '使い切った').toContainText('No free takes left today');

  await unfold(p);
  await check(p.locator('#ai > button')).toContainText('Cloudflare: free-1');
  await check(p.locator('#ai .off'), '外すものはない').toBeHidden();
  const sent = p.locator('#ai .about span');
  await check(sent).toBeHidden();
  await p.locator('#ai .about button').hover();
  await check(sent, '曲の送り先').toBeVisible();
  await check(sent).toContainText('sent to Cloudflare');
  await takeShot(p, 'lent');
  await p.mouse.move(10, 400);
  await check(sent).toBeHidden();
  await p.locator('#ai .about button').focus();
  await check(sent, 'キーボードと指でも読める').toBeVisible();
  await check(getTold(p), 'ほかの送り先だけを書いた文は出さない').toBeEmpty();
  await join(p, 'good');
  await check(p.locator('#ai > button')).toContainText('OpenAI: large');
  await check(p.locator('#ai .about'), '自分のキーなら出さない').toBeHidden();
  await p.keyboard.press('Escape');
  await getSeek(p).click();
  await check.poll(() => calls.filter(c => c[2] === 'large').length, '確かめと、頼み').toBe(2);
  check(asked[0], 'アプリの AI には頼まない').toHaveLength(2);

  await p.click('#more');
  await p.click('#ai .off');
  await check(p.locator('#ai > button'), '外すと戻る').toContainText('Cloudflare: free-1');
});

test('自分のキーが途中で通らなくなっても、外すまではアプリの AI に送らない', async ({ open }) => {
  const asked: unknown[][] = [];
  const p = await open(1280, 860, 'light', {
    lang: 'en',
    host: 'ferrode.localhost',
    prepare: async p => void asked.push(await lend(p, () => ({ body: answer, contentType: 'text/event-stream' }))),
  });
  await serve(p);
  await unfold(p);
  await join(p, 'good');
  await p.route('https://api.openai.com/**', r =>
    r.fulfill({ status: 401, headers: { 'access-control-allow-origin': '*' } }),
  );
  await p.keyboard.press('Escape');
  await lift(p, 'kick').click();
  await getSeek(p).click();
  await check(getMsg(p)).toHaveText('The API key was not accepted');
  await getSeek(p).click();
  await check(getMsg(p)).toHaveText('Connect an AI first');
  await check(p.locator('#ai > button')).toContainText('Off');
  check(asked[0], '断りなく送らない').toEqual([]);
  await p.click('#ai .off');
  await check(p.locator('#ai > button'), '外すと戻る').toContainText('Cloudflare: free-1');
});

test('キーは、どこにも書かず、読み込み直すと忘れる', async ({ open }) => {
  const { p } = await openReady(open);
  await join(p, 'good');
  await check(getStar(p)).toBeVisible();
  check(await readLeft(p)).not.toContain('good');

  await p.reload();
  await wait(p, 700);
  await check(getStar(p)).toBeHidden();
  await unfold(p);
  await check(getField(p, 'Service'), 'キーのほかは、選び直さなくてよい').toHaveText('OpenAI');
  await check(getField(p, 'Model')).toHaveValue('large');
  await check(getField(p, 'API key')).toHaveValue('');
  await check(p.locator('#ai .off'), 'もう外すものはない').toBeHidden();
  await getField(p, 'API key').fill('good');
  await p.click('#ai .go-ai');
  await check(getStar(p)).toBeVisible();
});

test('前の版が保存したキーは、開いたときに消し、そのページでだけ使う', async ({ open }) => {
  const { p } = await openReady(open);
  const seed = { service: 'openai', base: '', key: 'sk-old-good', model: 'large', on: true };
  await p.evaluate(v => localStorage.setItem('ferrode.ai', JSON.stringify(v)), seed);
  await p.reload();
  await check(getStar(p), '急につながらなくならない').toBeVisible();
  check(await readLeft(p)).not.toContain('sk-old');
  check(await readLeft(p), '選び直さなくてよい').toContain('large');
  await p.reload();
  await wait(p, 700);
  await check(getStar(p)).toBeHidden();

  // もう開けない形で残っていても、消す
  await p.evaluate(v => localStorage.setItem('ferrode.ai', JSON.stringify(v)), { ...seed, service: 'gone' });
  await p.reload();
  await wait(p, 700);
  check(await readLeft(p)).not.toContain('sk-old');
});

test('保存できないブラウザでも使え、前に保存したキーは残さない', async ({ open }) => {
  const { p } = await openReady(open);
  await p.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new Error('full');
    };
  });
  const seed = { service: 'openai', base: '', key: 'sk-old-good', model: 'large', on: true };
  await p.evaluate(v => localStorage.setItem('ferrode.ai', JSON.stringify(v)), seed);
  await p.reload();
  await check(getStar(p)).toBeVisible();
  check(await readLeft(p)).not.toContain('sk-old');
  await unfold(p);
  await getField(p, 'API key').fill('good');
  await p.click('#ai .go-ai');
  await check(getTold(p)).toHaveText('Connected');
});

test('キーの要らないサーバーは、次に開いたときもつながっている', async ({ open }) => {
  const { p } = await openReady(open);
  await p.route('http://localhost:11434/**', r =>
    r.fulfill({
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      body: r.request().postData() ? 'data: {"choices":[{"delta":{"content":"OK"}}]}\n\n' : '{"data":[]}',
    }),
  );
  await choose(p, 'Other');
  await getField(p, 'Address').fill('http://localhost:11434/v1');
  await getField(p, 'Model').fill('small');
  await p.click('#ai .go-ai');
  await check(getStar(p)).toBeVisible();
  await p.reload();
  await check(getStar(p)).toBeVisible();
});

test('提供元を変えたら、前のキーを送らない', async ({ open }) => {
  const { p, calls } = await openReady(open);
  await choose(p, 'OpenAI');
  await getField(p, 'API key').fill('good');
  await getField(p, 'Model').fill('large');
  await check.poll(() => calls.length).toBe(1);
  await choose(p, 'Anthropic');
  await check(getField(p, 'API key')).toHaveValue('');
  await check(getField(p, 'Model')).toHaveValue('');
  await p.waitForTimeout(300);
  check(calls.map(c => c[0])).toEqual(['api.openai.com']);
});

test('自分のサーバーは、安全なアドレスだけ', async ({ open }) => {
  const { p, calls } = await openReady(open, 390);
  await check(getField(p, 'Address')).toBeHidden();
  await choose(p, 'Other');
  await getField(p, 'Address').fill('http://example.com/v1');
  await getField(p, 'API key').fill('good');
  await getField(p, 'Model').fill('large');
  await p.click('#ai .go-ai');
  await check(getTold(p)).toHaveText('The address must start with https://, or be on this computer');
  check(calls).toEqual([]);
  await getField(p, 'Address').fill('https://example.com/v1');
  await getField(p, 'Address').blur();
  await check(getField(p, 'API key'), 'ほかのサーバーへ、前のキーを送らない').toHaveValue('');
  check(calls.filter(c => c[1])).toEqual([]);
  await getField(p, 'API key').fill('good');
  await getField(p, 'Model').fill('large');
  await p.click('#ai .go-ai');
  await check(getTold(p)).toHaveText('Connected');
  await checkFit(p);
  await takeShot(p, 'narrow');
});

test('つないでいなければ、Ctrl+I で設定へ案内する', async ({ open }) => {
  const p = await open(1280, 860, 'dark', { lang: 'ja' });
  await p.click('#code');
  await p.keyboard.press('Control+i');
  await check(getMsg(p)).toHaveText('先に AI をつないでください');
  await check(getField(p, 'Service')).toBeFocused();
  await takeShot(p, 'dark');
  await p.keyboard.press('Control+i'); // 開いたままもう一度押しても、誤りにならない
  await check(getField(p, 'Service')).toBeVisible();
});

for (const [width, height] of [
  [1280, 860],
  [390, 780],
])
  test(`つないでいなくても、磁石で音を変えて残せる(${width})`, async ({ open }) => {
    const p = await open(width, height, 'light', { lang: 'en' });
    const was = await getCode(p).inputValue();
    await check(lift(p, 'kick'), 'トラックの磁石はいつも出ている').toBeVisible();
    await check(getStar(p)).toBeHidden();
    await checkFit(p);
    await enter(p);
    await getSide(p, 'up').click();
    await wait(p, 800);
    await check(getLine(p)).toHaveText(/density 0\.\d+/);
    await takeShot(p, `alone-${width}`);
    await getKeep(p).click();
    await check(getCode(p), 'Keep で文字に残る').toHaveValue(/density 0\.\d+/);
    await p.keyboard.press('Control+z');
    await check(getCode(p)).toHaveValue(was);

    const checkInvited = async (from: string) => {
      await check(getMsg(p), from).toHaveText('Connect an AI first');
      await check(getField(p, 'Service'), from).toBeFocused();
      await p.keyboard.press('Escape');
      await check(p.locator('#menu'), from).toBeHidden();
      await check(p.locator('#magnet'), from).toBeVisible();
    };
    await getSeek(p).click();
    await checkInvited('Takes');
    await getCircle(p).focus();
    await p.keyboard.press('Enter');
    await checkInvited('円の上で Enter');
    await p.click('#magnet .tabs .part');
    await p.locator('#magnet .chips button').first().click();
    await checkInvited('新しいトラック');

    await getCircle(p).focus();
    await p.keyboard.press('Escape');
    await check(p.locator('#score'), '譜面へ戻る').toBeVisible();
    await check(p.locator('#lanes .magnet').first(), '隠れた Track の代わりに').toBeFocused();
  });

test('相手を選ぶまで、キーをどこにも送らない', async ({ open }) => {
  const { p, calls } = await openReady(open);
  await getField(p, 'API key').fill('good');
  await getField(p, 'API key').blur();
  await p.waitForTimeout(200);
  check(calls).toEqual([]);
  await choose(p, 'OpenAI');
  await check(getField(p, 'API key'), '先に書いたキーは残す').toHaveValue('good');
  await check(p.locator('#ai .arrow')).toBeVisible();
  check(calls.map(c => c[0])).toEqual(['api.openai.com']);
});

test('Other に入れたキーは、アドレスが読めなくても、ほかの提供元へ送らない', async ({ open }) => {
  const { p, calls } = await openReady(open);
  const key = getField(p, 'API key');
  for (const address of ['', 'llm.example.com/v1', 'localhost:1234/v1']) {
    await choose(p, 'Other');
    await getField(p, 'Address').fill(address);
    await key.fill('company-secret');
    await choose(p, 'OpenAI');
    await check(key, address).toHaveValue('');
  }
  await key.fill('');
  await choose(p, 'Other');
  await getField(p, 'Address').fill('localhost:1234/v1');
  await key.fill('company-secret');
  await getField(p, 'Model').fill('large');
  await getField(p, 'Address').fill('https://own.example/v1');
  await getField(p, 'Address').blur();
  await check.poll(() => calls.map(c => c[0]), 'アドレスを後から書いた相手').toContain('own.example');
  await check(key, 'まだ同じ相手').toHaveValue('company-secret');
  await check(getField(p, 'Model')).toHaveValue('large');
  check(calls.filter(c => c[1])).toEqual([]);
});

test('ほかの提供元のキーは送らずに知らせ、正しい提供元を選び直せばそのまま使える', async ({ open }) => {
  const { p, calls } = await openReady(open);
  const key = 'sk-ant-good';
  await getField(p, 'API key').fill(key);
  await getField(p, 'API key').blur();
  await check(getTold(p), '提供元を選ぶ前').toBeEmpty();
  await choose(p, 'OpenRouter');
  await check(getTold(p)).toHaveText('This looks like a key for Anthropic, so it was not sent to OpenRouter');
  await check(getField(p, 'Model'), 'キーの要らない候補は出す').toHaveAttribute('placeholder', 'Choose or type a name');
  await getField(p, 'Model').fill('ow');
  await check(getTold(p), '名前を書いても、知らせは消えない').toHaveClass('bad');
  await takeShot(p, 'stray');
  await choose(p, 'OpenAI');
  await check(getField(p, 'API key'), 'どちらのものでもなければ、残さない').toHaveValue('');
  await check(getTold(p)).toBeEmpty();
  await getField(p, 'API key').fill(key);
  await getField(p, 'Model').fill('large');
  await check(getTold(p)).toHaveText('This looks like a key for Anthropic, so it was not sent to OpenAI');
  await p.click('#ai .go-ai');
  await check(getTold(p)).toHaveText('This looks like a key for Anthropic, so it was not sent to OpenAI');
  check(calls, 'どこにも送っていない').toEqual([['openrouter.ai', '', '']]);

  await choose(p, 'Anthropic');
  await check(getField(p, 'API key')).toHaveValue(key);
  await check(getField(p, 'Model')).toHaveAttribute('placeholder', 'Choose or type a name');
  check(calls.slice(1)).toEqual([['api.anthropic.com', key, '']]);
});

test('Other では、Connect を押すまでキーを送らない', async ({ open }) => {
  const { p, calls } = await openReady(open);
  await choose(p, 'Other');
  await getField(p, 'API key').fill('good');
  await getField(p, 'Address').fill('https://typo.example/v1');
  await getField(p, 'Address').blur();
  await check.poll(() => calls, '打ち間違えた相手').toEqual([['typo.example', '', '']]);
  await getField(p, 'Address').fill('https://own.example/v1');
  await getField(p, 'API key').fill('good');
  await getField(p, 'Model').fill('large');
  await check.poll(() => calls.length).toBe(3);
  check(calls.filter(c => c[1])).toEqual([]);
  await check(p.locator('#ai .arrow'), 'まだ候補はない').toBeHidden();
  await p.click('#ai .go-ai');
  await check(getTold(p)).toHaveText('Connected');
  await check(p.locator('#ai .arrow'), 'つないだ後は候補が出る').toBeVisible();
  check(new Set(calls.filter(c => c[1]).map(c => c[0]))).toEqual(new Set(['own.example']));

  await p.reload();
  await unfold(p);
  await check(getField(p, 'Address'), '次に開いたとき').toHaveValue('https://own.example/v1');
  await check(getField(p, 'API key')).toHaveValue('');
  await check(getStar(p)).toBeHidden();
});

test('確かめている間に書き換えたら、前の結果は使わない', async ({ open }) => {
  const { p } = await openReady(open);
  await p.evaluate(() => {
    const fetchOriginal = window.fetch;
    window.fetch = async (u, o) => {
      const r = await fetchOriginal(u, { ...o, signal: null });
      await new Promise(done => setTimeout(done, 400));
      return r;
    };
  });
  await choose(p, 'OpenAI');
  await getField(p, 'API key').fill('good');
  await getField(p, 'Model').fill('large');
  await p.click('#ai .go-ai');
  await choose(p, 'Anthropic');
  await p.waitForTimeout(900);
  await check(getStar(p)).toBeHidden();
  await check(getTold(p)).toBeEmpty();
  await check(p.locator('#ai .arrow'), '前の提供元のモデル').toBeHidden();
  await check(p.locator('#ai .go-ai')).toBeEnabled();
});

test('キーは、ほかのタブに渡らず、ほかのタブでつないでも替わらない', async ({ open }) => {
  const { p } = await openReady(open);
  await join(p, 'sk-one-good');
  const q = await p.context().newPage();
  await serve(q);
  await q.goto(p.url());
  await unfold(q);
  await check(getField(q, 'API key')).toHaveValue('');
  await join(q, 'sk-two-good');
  await q.waitForTimeout(300);
  await check(getField(p, 'API key')).toHaveValue('sk-one-good');
  await check(getStar(p)).toBeVisible();
  check(await readLeft(p)).not.toContain('-good');

  await q.click('#ai .off');
  await check(getStar(p), 'ほかのタブで外したら、こちらでも外れる').toBeHidden();
  await check(getField(p, 'API key')).toHaveValue('');
  check(await p.evaluate(() => localStorage.getItem('ferrode.ai'))).toBeNull();

  await getField(p, 'API key').fill('sk-half');
  await join(q, 'sk-two-good');
  await q.click('#ai .off');
  await q.waitForTimeout(300);
  await check(getField(p, 'API key'), '書きかけは消さない').toHaveValue('sk-half');
});

test('欄の中の Ctrl+Z は、曲を戻さない', async ({ open }) => {
  const { p } = await openReady(open);
  await p.locator('#code').evaluate((c: HTMLTextAreaElement) => {
    c.focus();
    c.setSelectionRange(0, 0);
  });
  await p.keyboard.type('# mine');
  await p.keyboard.press('Control+Enter');
  const src = await p.locator('#code').inputValue();
  if (!(await getField(p, 'Model').isVisible())) await p.click('#more');
  await getField(p, 'Model').focus();
  await p.keyboard.type('abc');
  await p.keyboard.press('Control+z');
  await check(getField(p, 'Model')).not.toHaveValue('abc');
  await check(p.locator('#code')).toHaveValue(src);
});

test('どの欄からでも書けて、分かったところから候補が出る', async ({ open }) => {
  const { p } = await openReady(open);
  const model = getField(p, 'Model');
  await check(model).toHaveAttribute('placeholder', 'Choose a service to see the list');
  await model.fill('large');
  await getField(p, 'API key').fill('good');
  await choose(p, 'OpenAI');
  await check(model, '先に書いた名前').toHaveValue('large');
  await check(p.locator('#ai .arrow')).toBeVisible();
  await p.click('#ai .go-ai');
  await check(getTold(p)).toHaveText('Connected');
});

/** 見えている候補。選んでいる所に > を付ける */
const listShown = (p: Page) =>
  p
    .locator('.nest:popover-open > li')
    .evaluateAll(l => l.map(li => (li.ariaSelected ? '> ' : '') + li.querySelector('span')?.textContent));
const getItem = (p: Page, name: string) =>
  p.locator('.nest li', { has: p.locator(`:scope > span:text-is("${name}")`) });
/** OpenRouter を選び、候補が来るのを待つ */
const openOffered = async (open: Parameters<typeof openReady>[0], width?: number) => {
  const { p, calls } = await openReady(open, width);
  await choose(p, 'OpenRouter');
  await check(p.locator('#ai .arrow')).toBeVisible();
  return { p, calls, model: getField(p, 'Model') };
};

test('キーの要らない一覧は、提供元を選べば出る', async ({ open }) => {
  const { p, calls } = await openReady(open);
  const model = getField(p, 'Model');
  await choose(p, 'OpenAI');
  await check(model).toHaveAttribute('placeholder', 'Enter the key to see the list');
  await check(p.locator('#ai .arrow'), '候補がないのに、選べる印を出さない').toBeHidden();
  check(calls, 'キーを入れる前').toEqual([]);
  await choose(p, 'OpenRouter');
  await check(model).toHaveAttribute('placeholder', 'Choose or type a name');
  check(calls).toEqual([['openrouter.ai', '', '']]);
});

test('候補は入れ子。マウスを重ねれば横へ開き、押せば欄に入る', async ({ open }) => {
  const { p, model } = await openOffered(open);
  await model.click();
  check(await listShown(p)).toEqual(['Abc', 'Zed']);
  await getItem(p, 'Zed').hover();
  await getItem(p, 'Fox').hover();
  check(await listShown(p)).toEqual(['Abc', 'Zed', '> Fox', 'Fox 2', 'Fox 1', 'Owl 1']);
  await takeShot(p, 'nested');
  await getItem(p, 'Abc').hover();
  await check.poll(() => listShown(p), 'ほかへ移れば閉じる').toEqual(['> Abc', 'X', 'Zed']);
  await getItem(p, 'Zed').hover();
  await getItem(p, 'Fox').hover();
  await getItem(p, 'Fox 1').click();
  await check(model).toHaveValue('zed/fox-1');
  check(await listShown(p), '選んだ後').toEqual([]);
  await p.click('#ai .arrow');
  await check(getItem(p, 'Zed'), 'いまのものへ至る道').toHaveAttribute('aria-current', 'true');
  await p.mouse.click(300, 600);
  check(await listShown(p), 'ほかを押した後').toEqual([]);
});

test('横の続きへ斜めに向かう間は、途中の項目を開かない', async ({ open }) => {
  const { p, model } = await openOffered(open);
  await model.click();
  await getItem(p, 'Abc').hover();
  const from = (await getItem(p, 'Abc').boundingBox())!;
  const to = (await getItem(p, 'X').boundingBox())!;
  const way = Math.sign(to.x - from.x);
  const [x, y] = [from.x + from.width / 2, from.y + from.height - 4];
  await p.mouse.move(x, y);
  await p.mouse.move(x + way * 12, y + 12, { steps: 3 }); // 隣の Zed に入る
  check(await listShown(p)).toEqual(['> Abc', 'X', 'Zed']);
  await check.poll(() => listShown(p), 'そこで止まれば開く').toEqual(['Abc', '> Zed', 'Fox', 'Owl 1']);
});

test('Service も同じ一覧から選ぶ。入れ子はない', async ({ open }) => {
  const { p, calls } = await openReady(open);
  const service = getField(p, 'Service');
  const press = async (...keys: string[]) => {
    for (const k of keys) await p.keyboard.press(k);
    return listShown(p);
  };
  const all = ['Anthropic', 'OpenAI', 'Google', 'OpenRouter', 'Other'];
  const markAt = (name: string) => all.map(x => (x === name ? `> ${x}` : x));
  await service.click();
  check(await listShown(p)).toEqual(all);
  await takeShot(p, 'service');
  const [a, b] = [(await service.boundingBox())!, (await p.locator('#service-nest').boundingBox())!];
  check([b.x, b.width], '欄と同じ幅').toEqual([a.x, a.width]);
  await service.click();
  check(await listShown(p), 'もう一度押せば閉じる').toEqual([]);

  check(await press('ArrowDown')).toEqual(markAt('Anthropic'));
  check(await press('o'), '頭文字で移る').toEqual(markAt('OpenAI'));
  check(await press('o')).toEqual(markAt('OpenRouter'));
  check(await press('Escape')).toEqual([]);
  await check(service, 'まだ選んでいない').toHaveText('Choose');
  check(await press('Enter', 'g', 'Enter')).toEqual([]);
  await check(service).toHaveText('Google');
  check(await press('Space'), 'いまのものから始まる').toEqual(markAt('Google'));
  check(await press('ArrowUp', 'Space')).toEqual([]);
  await check(service).toHaveText('OpenAI');
  await check(service).toBeFocused();
  await service.click();
  await getField(p, 'Model').click();
  check(await listShown(p), 'ほかの欄へ移れば閉じる').toEqual([]);
  check(calls).toEqual([]);
});

test('Service を選ばずに Connect を押したら、選ぶところへ戻す', async ({ open }) => {
  const { p, calls } = await openReady(open);
  await getField(p, 'API key').fill('good');
  await getField(p, 'Model').fill('large');
  await p.keyboard.press('Enter');
  await check(getTold(p)).toHaveText('Choose a service');
  await check(getField(p, 'Service')).toBeFocused();
  check(calls).toEqual([]);
  await choose(p, 'OpenAI');
  await check(getTold(p), '選べば消える').not.toHaveText('Choose a service');
  await p.click('#ai .go-ai');
  await check(getTold(p)).toHaveText('Connected');
});

test('候補は、キーボードだけでも選べる。欄にはいつでも書ける', async ({ open }) => {
  const { p, model } = await openOffered(open);
  const press = async (...keys: string[]) => {
    for (const k of keys) await p.keyboard.press(k);
    return listShown(p);
  };
  await model.focus();
  check(await listShown(p), '焦点だけでは開かない').toEqual([]);
  check(await press('ArrowDown')).toEqual(['> Abc', 'Zed']);
  check(await press('ArrowUp'), '端からは反対の端へ').toEqual(['Abc', '> Zed']);
  check(await press('ArrowRight', 'ArrowRight')).toEqual(['Abc', 'Zed', 'Fox', '> Fox 2', 'Fox 1', 'Owl 1']);
  check(await press('ArrowLeft')).toEqual(['Abc', 'Zed', '> Fox', 'Owl 1']);
  check(await press('Escape')).toEqual([]);
  await check(model, 'メニューは閉じない').toBeFocused();
  await press('ArrowDown', 'ArrowDown', 'Enter', 'ArrowRight', 'ArrowDown', 'Enter');
  await check(model).toHaveValue('zed/fox-1');

  await model.fill('');
  check(await listShown(p), '空にすれば、入れ子に戻る').toEqual(['Abc', 'Zed']);
  await p.keyboard.type('zed 1');
  check(await listShown(p), '打てば、合うものだけ').toEqual(['Fox 1', 'Owl 1']);
  check(await press('ArrowDown', 'ArrowDown', 'Enter')).toEqual([]);
  await check(model).toHaveValue('zed/owl-1');
  await model.fill('large');
  check(await listShown(p), '合うものがなければ閉じる').toEqual([]);
  await getField(p, 'API key').fill('good');
  await model.focus();
  await p.keyboard.press('Enter');
  await check(getTold(p), '選んでいないときの Enter は、つなぐ').toHaveText('Connected');
});

test('狭い画面では、続きを重ねて開く。指で押しても選べる', async ({ open }) => {
  const { p, model } = await openOffered(open, 390);
  const tap = (x: ReturnType<Page['locator']>) =>
    x.evaluate(e => {
      for (const type of ['pointerdown', 'click'])
        e.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', bubbles: true, cancelable: true }));
    });
  await tap(p.locator('#ai .arrow'));
  await check(model, '文字を打つ用意は出さない').not.toBeFocused();
  await tap(getItem(p, 'Zed'));
  await tap(getItem(p, 'Fox'));
  check(await listShown(p)).toEqual(['Abc', 'Zed', '> Fox', 'Fox 2', 'Fox 1', 'Owl 1']);
  await checkFit(p);
  for (const b of await p.locator('.nest:popover-open').all()) {
    const { x, y, width, height } = (await b.boundingBox())!;
    check(x >= 0 && y >= 0 && x + width <= 390 && y + height <= 860, '画面の中').toBe(true);
  }
  await takeShot(p, 'nested-narrow');
  await tap(getItem(p, 'Fox'));
  check(await listShown(p), 'もう一度押せば閉じる').toEqual(['Abc', 'Zed', '> Fox', 'Owl 1']);
  await tap(getItem(p, 'Owl 1'));
  await check(model).toHaveValue('zed/owl-1');
  await tap(p.locator('#ai .arrow'));
  await tap(p.locator('#ai output'));
  check(await listShown(p), '外を押した後').toEqual([]);
});

test('長い候補でも、選んでいる所が見えている', async ({ open }) => {
  const { p } = await openReady(open);
  const data = Array.from({ length: 60 }, (_, i) => ({ id: `m${i}/a`, name: `M${String(i).padStart(2, '0')}: A` }));
  await p.route('https://openrouter.ai/**', r =>
    r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { data } }),
  );
  await choose(p, 'OpenRouter');
  await p.click('#ai .arrow');
  for (let i = 0; i < 41; i++) await p.keyboard.press('ArrowDown');
  await check(getItem(p, 'M40')).toHaveAttribute('aria-selected', 'true');
  await check(getItem(p, 'M40')).toBeInViewport({ ratio: 1 });
  await getItem(p, 'M38').hover();
  await check(getItem(p, 'M38'), 'マウスに替えても、巻き戻らない').toBeInViewport({ ratio: 1 });
  await check(getItem(p, 'M38').locator('.nest')).toBeVisible();
});

test('候補が取れなければ知らせる。名前を書けばつながる', async ({ open }) => {
  const p = await open(1280, 860, 'dark', { lang: 'ja' });
  await serve(p);
  await p.route('**/v1/models', r => r.abort());
  await p.click('#more');
  await p.click('#ai > button');
  const model = getField(p, 'Model');
  await check(model).toHaveAttribute('placeholder', '提供元を選ぶと、候補が出ます');
  await choose(p, 'OpenAI');
  await getField(p, 'API key').fill('good');
  await getField(p, 'API key').blur();
  await check(getTold(p)).toHaveText('候補を取れませんでした');
  await takeShot(p, 'failed');
  await model.fill('large');
  await p.click('#ai .go-ai');
  await check(getTold(p)).toHaveText('つながりました');
});
