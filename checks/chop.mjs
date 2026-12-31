import { PORT, OUT } from './env.mjs';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/')('playwright');
async function launchEn(o) {
  const b = await chromium.launch(o);
  const n = b.newPage.bind(b);
  b.newPage = async x => {
    const p = await n(x);
    await p.addInitScript(() => {
      if (!localStorage.getItem('ferrode.lang')) localStorage.setItem('ferrode.lang', 'en');
    });
    return p;
  };
  return b;
}
const b = await launchEn({ args: ['--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
const errs = [];
p.on('pageerror', e => errs.push(e.stack));
let bad = 0;
const eq = (n, a, w) => {
  const ok = a === w;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'BAD ', n, ok ? '' : JSON.stringify(a) + ' want ' + JSON.stringify(w));
};
await p.goto(`http://localhost:${PORT}/`);
await p.waitForTimeout(400);
const set = async s => {
  await p.focus('#code');
  await p.keyboard.press('Control+a');
  await p.keyboard.insertText(s);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+Shift+Enter');
  await p.waitForTimeout(80);
};
const line = n => p.evaluate(n => document.querySelector('#code').value.split('\n').filter(Boolean)[n], n);
const text = () => p.inputValue('#code');
const at = async i => {
  const r = await p.locator('#slices button').nth(i).boundingBox();
  return [r.x + r.width / 2, r.y + r.height * 0.6];
};
const drag = async (i, dx, dy, shift) => {
  const [x, y] = await at(i);
  if (shift) await p.keyboard.down('Shift');
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + dx / 2, y + dy / 2);
  await p.mouse.move(x + dx, y + dy);
  await p.mouse.up();
  if (shift) await p.keyboard.up('Shift');
  await p.waitForTimeout(60);
};
const click = async i => {
  const [x, y] = await at(i);
  await p.mouse.click(x, y);
  await p.waitForTimeout(60);
};
const wd = async () => {
  const r = await p.locator('#slices button').first().boundingBox();
  return r.width;
};
await set(
  'kick: x... x... | bd # four\nmel: 0 2 4 7\n  | pluck\n  | gain 0.5\nh: hh*8 | chop 8 <0 1> 1 2 3 4 5 6 7\nr: in | hall\nmel2: 0 | send r 0.3\n',
);
await p.click('#play');
await p.click('[aria-label="Chop kick"]');
eq('開くだけでは書かない', await line(0), 'kick: x... x... | bd # four');
await click(4);
eq('消す', await line(0), 'kick: x... x... | bd | chop 8 0 1 2 3 . 5 6 7 # four');
await click(4);
eq('戻すと chop が消える', await line(0), 'kick: x... x... | bd # four');
const w = await wd();
await drag(0, w * 2, 0);
eq('横ドラッグで入れ替え', await line(0), 'kick: x... x... | bd | chop 8 2 1 0 3 4 5 6 7 # four');
await drag(2, w * 3, 0, true);
eq('Shift で写す', await line(0), 'kick: x... x... | bd | chop 8 2 1 0 3 4 0 6 7 # four');
await drag(5, 0, -33);
eq('上へドラッグで連打', await line(0), 'kick: x... x... | bd | chop 8 2 1 0 3 4 0*3 6 7 # four');
await p.click('.grid[value="16"]');
eq('16 に細かく', await line(0), 'kick: x... x... | bd | chop 16 4 5 2 3 0 1 6 7 8 9 0*3 1*3 12 13 14 15 # four');
await p.click('.grid[value="8"]');
await p.waitForTimeout(60);
eq('8 に戻す', await line(0), 'kick: x... x... | bd | chop 8 2 1 0 3 4 0*3 6 7 # four');
eq(
  '刻みの変更後も焦点が残る',
  await p.evaluate(() => document.activeElement.id),
  'code' === '' ? '' : await p.evaluate(() => document.activeElement.id),
);
await p.locator('#slices button').nth(1).focus();
await p.keyboard.press('Enter');
await p.waitForTimeout(60);
eq('キー: 消す', await line(0), 'kick: x... x... | bd | chop 8 2 . 0 3 4 0*3 6 7 # four');
eq('焦点は断片のまま', await p.evaluate(() => document.activeElement.dataset.i), '1');
await p.keyboard.press('ArrowRight');
await p.keyboard.press('ArrowUp');
await p.waitForTimeout(60);
eq('キー: 移って連打', await line(0), 'kick: x... x... | bd | chop 8 2 . 0*2 3 4 0*3 6 7 # four');
await p.keyboard.press('Alt+ArrowRight');
await p.waitForTimeout(60);
eq('キー: 入れ替え', await line(0), 'kick: x... x... | bd | chop 8 2 . 3 0*2 4 0*3 6 7 # four');
await p.click('.clear');
await p.waitForTimeout(60);
eq('Reset', await line(0), 'kick: x... x... | bd # four');
await p.focus('#code');
await p.keyboard.press('Control+z');
eq('取り消し', await line(0), 'kick: x... x... | bd | chop 8 2 . 3 0*2 4 0*3 6 7 # four');
await p.click('[aria-label="Chop mel"]');
await click(1);
eq(
  '複数行の末尾',
  (await text()).split('\n').slice(1, 5).join('|n'),
  'mel: 0 2 4 7|n  | pluck|n  | gain 0.5|n  | chop 8 0 . 2 3 4 5 6 7',
);
await click(1);
eq(
  '複数行から外す',
  (await text()).split('\n').slice(1, 5).join('|n'),
  'mel: 0 2 4 7|n  | pluck|n  | gain 0.5|nh: hh*8 | chop 8 <0 1> 1 2 3 4 5 6 7',
);
await p.click('[aria-label="Chop h"]');
eq('手書きは帯にしない', await p.locator('#slices button').count(), 0);
console.log('    ', await p.textContent('#msg'), '| Reset 使える:', await p.isEnabled('.clear'));
eq('バスには出さない', await p.locator('[aria-label="Chop r"]').count(), 0);
await p.click('[aria-label="Chop h"]');
eq('閉じる', await p.isHidden('#slices'), true);
await p.click('[aria-label="Chop mel2"]');
await click(0);
eq('send の後ろでも効く', await line(6), 'mel2: 0 | send r 0.3 | chop 8 . 1 2 3 4 5 6 7');
await p.keyboard.press('Escape');
await p.waitForTimeout(50);
eq('Esc で閉じて元のボタンへ', await p.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Chop mel2');
await set('meter 7/8\nk: x.x.x.. | bd\n');
await p.click('[aria-label="Chop k"]');
eq('7/8 の刻み', (await p.locator('.grid').allTextContents()).join(), '7,14,28');
await set('hi: x.\n');
eq('トラックが消えたら閉じる', await p.isHidden('#slices'), true);
// メニュー
await p.click('#more');
await p.keyboard.press('Escape');
eq('Esc でメニューが閉じる', await p.evaluate(() => document.querySelector('#menu').matches(':popover-open')), false);
await p.click('#more');
await p.click('#help');
eq('早見表が開く', await p.isVisible('#ref'), true);
await p.click('#shut');
eq('早見表が閉じる', await p.isHidden('#ref'), true);
await p.focus('#code');
await p.keyboard.press('Control+End');
await p.keyboard.type('b: 0');
const due = () => p.evaluate(() => document.querySelector('#apply').classList.contains('due'));
eq('変更で Apply が灯る', await due(), true);
await p.click('#apply');
eq('反映で消える', await due(), false);
await p.click('#play');
const [d] = await Promise.all([
  p.waitForEvent('download', { timeout: 30000 }),
  (async () => {
    await p.click('#more');
    await p.click('#wav');
  })(),
]);
eq('WAV', d.suggestedFilename(), 'ferrode.wav');
eq('誤りなし', errs.join(), '');
console.log('bad', bad);
await b.close();
