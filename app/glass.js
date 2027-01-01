// コンクリートの枠にはめた磨りガラス。
// 奥に巨大な題字を置き、ガラスの升ごとに、にじんだ像と砂目を一度だけ描いておく。
// 毎フレームの計算はないので、演奏の描画を重くしない。

const BLUR = 13; // にじみの強さ。題字の幅が 880px のときの目安

const root = document.documentElement;
const $ = q => document.querySelector(q);
const canvas = document.body.insertBefore(document.createElement('canvas'), document.body.firstChild);
canvas.id = 'behind';
canvas.setAttribute('aria-hidden', 'true');
const word = new Path2D($('#logo path').getAttribute('d'));
const [bx, by, bw, bh] = $('#logo').getAttribute('viewBox').split(' ').map(Number);

/** 縮めてから引き伸ばしてぼかす。canvas の filter が使えないブラウザでも同じ見え方になる */
function melt(src, radius) {
  let from = src;
  let w = src.width;
  let h = src.height;
  const steps = Math.max(1, Math.round(Math.log2(radius)));
  const sizes = [];
  const next = (nw, nh) => {
    const c = new OffscreenCanvas(nw, nh);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(from, 0, 0, nw, nh);
    from = c;
  };
  for (let i = 0; i < steps; i++) {
    sizes.push([w, h]);
    w = Math.max(1, Math.ceil(w / 2));
    h = Math.max(1, Math.ceil(h / 2));
    next(w, h);
  }
  while (sizes.length) next(...sizes.pop());
  return from;
}

/** 砂を当てた面の粒。明るい粒と暗い粒を、ごく薄く散らす */
const sand = (() => {
  const c = new OffscreenCanvas(256, 256);
  const g = c.getContext('2d');
  const im = g.createImageData(256, 256);
  let s = 11;
  for (let i = 0; i < im.data.length; i += 4) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const v = s / 2147483648;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = v < 0.5 ? 0 : 255;
    im.data[i + 3] = Math.abs(v - 0.5) * 2 * 255;
  }
  g.putImageData(im, 0, 0);
  return c;
})();

function draw() {
  const w = innerWidth;
  const h = innerHeight;
  const d = Math.min(2, devicePixelRatio || 1);
  const css = getComputedStyle(root);
  const c = k => css.getPropertyValue(`--${k}`).trim();
  canvas.width = w * d;
  canvas.height = h * d;
  const back = new OffscreenCanvas(w * d, h * d);
  const b = back.getContext('2d');
  const g = canvas.getContext('2d');
  const letters = (x, y, width, color) => {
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
  b.fillStyle = c('field');
  b.fillRect(0, 0, w, h);
  const wide = Math.min(1100, $('#pos').getBoundingClientRect().right - 24); // 隣のボタンは不透明なので、下に隠れない幅にする
  letters(w < 560 ? 14 : 20, 12, wide, c('hot'));
  const ref = $('#ref').getBoundingClientRect();
  if (ref.width) letters(ref.left - ref.width * 0.2, ref.top + 60, ref.width * 3.4, c('deep')); // 早見表の奥は、題字の大写し
  g.drawImage(back, 0, 0);
  const soft = melt(back, BLUR * d * Math.max(0.5, wide / 880));
  const grain = g.createPattern(sand, 'repeat');

  for (const el of document.querySelectorAll('#pos, #views, #more, #score, #magnet, #tree, #ref')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    g.save();
    g.beginPath();
    g.rect(r.left * d, r.top * d, r.width * d, r.height * d);
    g.clip();
    g.drawImage(soft, 0, 0);
    g.globalAlpha = Number(
      c({ score: 'tint-score', magnet: 'tint-score', ref: 'tint-ref', tree: 'tint-ref' }[el.id] ?? 'tint'),
    );
    g.fillStyle = c('milk');
    g.fillRect(r.left * d, r.top * d, r.width * d, r.height * d);
    g.globalAlpha = Number(c('sand')) * (el.id === 'magnet' ? 0.4 : 1);
    g.fillStyle = grain;
    g.fillRect(r.left * d, r.top * d, r.width * d, r.height * d);
    g.restore();
  }
}
let queued = 0;
const later = () => {
  cancelAnimationFrame(queued);
  queued = requestAnimationFrame(draw);
};
const ro = new ResizeObserver(later);
for (const q of ['#pos', '#more', '#score', '#magnet', '#tree', '#ref', 'body']) ro.observe($(q));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', later);
new MutationObserver(later).observe(root, { attributeFilter: ['data-theme'] });
