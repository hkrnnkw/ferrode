// 色の決まり。値を書くのは app/style/color.css の色見本だけ、ほかは役割の名前だけを使う
import test from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';

const HOME = 'app/style/color.css';
const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const stripComments = (s: string) => s.replace(/\/\*[^]*?\*\//g, '');
/** { } の中の --名前: 値 */
const parseVars = (s: string) => new Map([...s.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2]]));

const [samples, light, auto, dark] = stripComments(read(HOME))
  .split(/:root[^{]*\{/)
  .slice(1)
  .map(parseVars);
const files = globSync(['app/**/*.{css,ts}', 'index.html'], { cwd: new URL('..', import.meta.url) })
  .map(f => f.replaceAll('\\', '/'))
  .filter(f => f !== HOME && f !== 'app/ja.ts');

/** 役割の名前から、色見本の値へ */
const getColor = (theme: Map<string, string>, role: string) => {
  const name = /^var\(--([\w-]+)\)$/.exec(theme.get(role) ?? '')?.[1] ?? '';
  const hex = samples.get(name);
  assert.ok(hex, `${role} は色見本を指していない`);
  return hex;
};
/** sRGB の 16 進から、光の量に比例した R G B へ */
const toLinear = (hex: string) =>
  [1, 3, 5]
    .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
/** OKLCH の明るさ・鮮やかさ・色相 */
function toOklch(hex: string): [l: number, c: number, h: number] {
  const [r, g, b] = toLinear(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    Math.hypot(x, y),
    ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
  ];
}
/** WCAG の明るさの比 */
const measureContrast = (a: string, b: string) => {
  const [hi, lo] = [a, b]
    .map(toLinear)
    .map(([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b)
    .sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};

test('色の値は color.css のほかに書かない', () => {
  for (const f of files) {
    // 題字の輪郭や番号の # と分けるため、16 進は 3・4・6・8 桁で終わるものだけを数える
    const src = f.endsWith('.css') ? stripComments(read(f)) : read(f).replace(/(?:href|xlink:href)="#[^"]*"/g, '');
    const found = src.match(
      /(?<![\w&/])#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(\s*[\d.]/gi,
    );
    assert.deepEqual(found ?? [], [], `${f} に色の値がある。color.css の役割を使う`);
    if (f.endsWith('.css'))
      for (const [, prop, value] of src.matchAll(
        /(?<![\w-])((?:background|border|outline|text-decoration|caret|accent|box-shadow|fill|stroke|color)[\w-]*):\s*([^;}]+)/g,
      ))
        assert.doesNotMatch(
          value.replace(/var\([^)]*\)/g, ''),
          /\b(?:white|black|gr[ae]y|silver|red|blue|navy|green|orange|yellow|purple|pink|brown)\b/i,
          `${f} の ${prop}`,
        );
  }
});

test('色見本は color.css の中だけで使い、役割はどれも使われている', () => {
  const all = files.map(f => [f, read(f)] as const);
  for (const [f, src] of all)
    for (const name of samples.keys())
      assert.ok(!src.includes(`--${name}`), `${f} が色見本 --${name} を直に使っている`);
  const text = all.map(([, src]) => src).join('\n');
  for (const role of light.keys())
    assert.match(text, new RegExp(`var\\(--${role}[,)]|'${role}'`), `--${role} はどこからも使われていない`);
  const used = new Set([light, dark].flatMap(t => [...t.values()].map(v => v.slice(6, -1))));
  assert.deepEqual(
    [...samples.keys()].filter(n => !used.has(n)),
    [],
    '使われていない色見本',
  );
});

test('CSS が使う名前は、どこかで決めてある', () => {
  const known = new Set([
    ...light.keys(),
    ...files.filter(f => f.endsWith('.css')).flatMap(f => [...parseVars(read(f)).keys()]),
  ]);
  // 位置や幅は、画面を動かすコードが入れる
  for (const f of files.filter(f => f.endsWith('.ts')))
    for (const m of read(f).matchAll(/setProperty\('--([\w-]+)'/g)) known.add(m[1]);
  for (const f of files.filter(f => f.endsWith('.css')))
    for (const [, name] of stripComments(read(f)).matchAll(/var\(--([\w-]+)/g))
      assert.ok(known.has(name), `${f} の --${name}`);
});

test('明るい画面と暗い画面は同じ役割を持ち、暗い画面の二か所は同じ', () => {
  assert.deepEqual([...light.keys()], [...dark.keys()]);
  assert.deepEqual([...auto], [...dark]);
});

test('色見本は、名前どおりの明るさと、系統ごとにそろった色相を持つ', () => {
  const HUE: Record<string, number> = { blue: 266, mist: 274, green: 180, orange: 60, yellow: 88, red: 33 };
  for (const [name, hex] of samples) {
    const [, family, step, alpha] = /^([a-z]+)-(\d+)(?:-a(\d+))?$/.exec(name) ?? [];
    const [l, c, h] = toOklch(hex);
    assert.ok(Math.abs(l * 100 - Number(step)) < 0.5, `--${name} の明るさは ${(l * 100).toFixed(1)}`);
    if (family === 'iron') assert.ok(c < 0.008, `--${name} に色が付いている`);
    else assert.ok(Math.abs(h - HUE[family]) < 2, `--${name} の色相は ${h.toFixed(0)}`);
    assert.equal(
      hex.slice(7),
      alpha
        ? Math.round((Number(alpha) / 100) * 255)
            .toString(16)
            .padStart(2, '0')
        : '',
      name,
    );
  }
});

test('文字は、地の上で楽に読める', () => {
  const pairs = `ink page, ink field, ink band, ink press, ink sound, on-ink ink, soft page, soft field, on-hot hot, on-hot hot-over,
    mark page, mark field, mark sound, verb page, key page, warn page, bad page, verb field, key field, warn field, bad field`;
  for (const [name, theme] of Object.entries({ light, dark }))
    for (const pair of pairs.split(',')) {
      const [text, ground] = pair.trim().split(' ');
      const ratio = measureContrast(getColor(theme, text), getColor(theme, ground));
      assert.ok(ratio >= 4.5, `${name}: ${ground} の上の ${text} は ${ratio.toFixed(2)}`);
    }
});
