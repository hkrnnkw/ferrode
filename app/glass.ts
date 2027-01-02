// コンクリートの枠にはめた磨りガラス。
// 奥に巨大な題字を置き、ガラスの升ごとに、にじんだ像と砂目を一度だけ描いておく。
// 毎フレームの計算はないので、演奏の描画を重くしない。

const BLUR = 13; // にじみの強さ。題字の幅が 880px のときの目安

const root = document.documentElement;
const $ = (q: string): Element => {
  const e = document.querySelector(q);
  if (!e) throw new Error(`${q} is missing from the page`);
  return e;
};
/** canvas の描く道具 */
const getBrush = (c: OffscreenCanvas): OffscreenCanvasRenderingContext2D => {
  const g = c.getContext('2d');
  if (!g) throw new Error('This browser cannot draw on a canvas');
  return g;
};
const canvas = document.body.insertBefore(document.createElement('canvas'), document.body.firstChild);
canvas.id = 'behind';
canvas.setAttribute('aria-hidden', 'true');
const word = new Path2D($('#logo path').getAttribute('d') ?? '');
const [bx, by, bw] = ($('#logo').getAttribute('viewBox') ?? '').split(' ').map(Number);

/** 縮めてから引き伸ばしてぼかす。canvas の filter が使えないブラウザでも同じ見え方になる */
function melt(src: OffscreenCanvas, radius: number): OffscreenCanvas {
  const steps = Math.max(1, Math.round(Math.log2(radius)));
  /** 元の大きさから、半分ずつ */
  const sizes: [w: number, h: number][] = [[src.width, src.height]];
  for (let i = 0; i < steps; i++) sizes.push([Math.ceil(sizes[i][0] / 2) || 1, Math.ceil(sizes[i][1] / 2) || 1]);
  const scaleCanvas = (from: OffscreenCanvas, [w, h]: [number, number]) => {
    const c = new OffscreenCanvas(w, h);
    const g = getBrush(c);
    g.imageSmoothingQuality = 'high';
    g.drawImage(from, 0, 0, w, h);
    return c;
  };
  return [...sizes.slice(1), ...sizes.slice(0, -1).reverse()].reduce(scaleCanvas, src);
}

/** 砂を当てた面の粒。明るい粒と暗い粒を、ごく薄く散らす */
const sand = (() => {
  const c = new OffscreenCanvas(256, 256);
  const g = getBrush(c);
  const im = g.createImageData(256, 256);
  const dots = im.data.length / 4;
  /** 決まった種から順に作る乱数。一つ前の値から次を作る */
  const dice = new Float64Array(dots + 1).fill(11, 0, 1);
  for (let i = 0; i < dots; i++) {
    dice[i + 1] = (dice[i] * 1103515245 + 12345) % 2147483648;
    const v = dice[i + 1] / 2147483648;
    im.data.fill(v < 0.5 ? 0 : 255, i * 4, i * 4 + 3);
    im.data[i * 4 + 3] = Math.abs(v - 0.5) * 2 * 255;
  }
  g.putImageData(im, 0, 0);
  return c;
})();

const TINTS: Record<string, string> = {
  score: 'tint-score',
  parts: 'tint-score',
  magnet: 'tint-score',
  ref: 'tint-ref',
  tree: 'tint-ref',
};
/** 奥の像と、それをにじませたもの。key は、描いたときの条件 */
interface Back {
  key: string;
  sharp: OffscreenCanvas;
  soft: OffscreenCanvas;
}
/** 奥の題字。にじませるのは重いので、条件が同じなら前に描いたもの(was)を使う。画面の上下の境を引いている間は、いつも同じになる */
function drawBackdrop(was: Back | null, w: number, h: number, d: number, getColor: (k: string) => string): Back {
  const wide = Math.min(1100, (w > 860 ? $('#pos').getBoundingClientRect().right : w) - 24); // 隣のボタンは不透明なので、広い画面ではその下に隠れない幅にする
  const ref = $('#ref').getBoundingClientRect();
  const big = ref.width ? [ref.left - ref.width * 0.2, ref.top + 60, ref.width * 3.4] : null; // 早見表の奥は、題字の大写し
  const key = [w, h, d, getColor('field'), getColor('hot'), getColor('deep'), wide, big].join();
  if (was?.key === key) return was;
  const sharp = new OffscreenCanvas(w * d, h * d);
  const b = getBrush(sharp);
  const drawLetters = (x: number, y: number, width: number, color: string) => {
    const k = width / bw;
    b.save();
    b.translate(x, y);
    b.scale(k, k);
    b.translate(-bx, -by);
    b.fillStyle = color;
    b.fill(word);
    b.restore();
  };
  b.scale(d, d);
  b.fillStyle = getColor('field');
  b.fillRect(0, 0, w, h);
  drawLetters(w < 560 ? 14 : 20, -0.04 * wide, wide, getColor('hot')); // 上の段は低い。字の頭を切って、胴を見せる
  if (big) drawLetters(big[0], big[1], big[2], getColor('deep'));
  return { key, sharp, soft: melt(sharp, BLUR * d * Math.max(0.5, wide / 880)) };
}
/** was は、前に描いた奥の像 */
function draw(was: Back | null): Back | null {
  const w = innerWidth;
  const h = innerHeight;
  const d = Math.min(2, devicePixelRatio || 1);
  const css = getComputedStyle(root);
  const getColor = (k: string) => css.getPropertyValue(`--${k}`).trim();
  const g = canvas.getContext('2d');
  if (!g) return was;
  const back = drawBackdrop(was, w, h, d, getColor);
  canvas.width = w * d;
  canvas.height = h * d;
  g.drawImage(back.sharp, 0, 0);
  const grain = g.createPattern(sand, 'repeat');

  for (const el of document.querySelectorAll('#pos, #more, #score, #parts, #magnet, #tree, #ref')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    g.save();
    g.beginPath();
    g.rect(r.left * d, r.top * d, r.width * d, r.height * d);
    g.clip();
    g.drawImage(back.soft, 0, 0);
    g.globalAlpha = Number(getColor(TINTS[el.id] ?? 'tint'));
    g.fillStyle = getColor('milk');
    g.fillRect(r.left * d, r.top * d, r.width * d, r.height * d);
    g.globalAlpha = Number(getColor('sand')) * (el.id === 'magnet' ? 0.4 : 1);
    if (grain) g.fillStyle = grain;
    g.fillRect(r.left * d, r.top * d, r.width * d, r.height * d);
    g.restore();
  }
  return back;
}
/** 描き直しの予約。続けて頼まれても、次の一コマで一度だけ描く */
class Redraw {
  private queued = 0;
  private back: Back | null = null;
  readonly schedule = (): void => {
    cancelAnimationFrame(this.queued);
    this.queued = requestAnimationFrame(() => {
      this.back = draw(this.back);
    });
  };
}
const { schedule } = new Redraw();
const ro = new ResizeObserver(schedule);
for (const q of ['#pos', '#more', '#score', '#parts', '#magnet', '#tree', '#ref', 'body']) ro.observe($(q));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', schedule);
new MutationObserver(schedule).observe(root, { attributeFilter: ['data-theme'] });
new MutationObserver(schedule).observe($('#head'), { attributeFilter: ['class'] }); // 下がっていた段が戻ったら、元の所に描き直す
