// 磁場。いまの音を中央の鉄とし、案を磁石として周りに置く。砂鉄が、どちらへ引かれているかを示す。
import { TRACKS, STEPS, blend, place, diff, copy } from './model.js';
import { gear, fit } from './gear.js';

const SNAP = 0.13; // ここまで寄れば、案そのもの
const noise = i => { const x = Math.sin(i * 127.1) * 43758.5453; return x - Math.floor(x); };

export class Field {
  constructor(app) { this.app = app; this.p = { x: 0, y: 0 }; }
  open(keep = false) {
    const { app } = this, { over } = app, W = app.stage.clientWidth, H = app.stage.clientHeight, small = W < 700, T = TRACKS[app.track];
    this.own = small ? 46 : Math.min(78, H * 0.17); this.r = small ? 27 : Math.min(44, H * 0.1);
    this.cx = W / 2; this.cy = H / 2; this.rx = Math.max(1, W / 2 - (small ? 48 : 130)); this.ry = Math.max(1, H / 2 - this.r - (small ? 42 : 66)); // 書体や CSS が届く前は、まだ広さがない
    this.base = app.kept[app.track];
    // 元の形も、離れたあとは戻れる場所として地図に残す
    const all = [...T.takes, { name: 'Origin', about: '最初の形', ...T.now }].filter(t => diff(this.base, t).length);
    const at = all.map(t => ({ take: t, ...place(app.track, this.base, t) })), most = Math.max(...at.map(a => a.n));
    this.most = most;
    const gap = Math.PI * 2 / Math.max(5.6, at.length + 0.8); // 重なる向きは押し広げる
    for (let k = 0; k < 80; k++) for (const a of at) for (const b of at) if (a !== b) { let d = Math.atan2(Math.sin(a.angle - b.angle), Math.cos(a.angle - b.angle)); if (Math.abs(d) < gap) { const s = (gap - Math.abs(d)) / 6 * (d < 0 || (d === 0 && at.indexOf(a) < at.indexOf(b)) ? -1 : 1); a.angle += s; b.angle -= s; } }
    this.takes = at.map(a => { const d = this.far(a.n); return { ...a, x: Math.cos(a.angle) * d, y: Math.sin(a.angle) * d }; });
    if (!keep) { this.p = { x: 0, y: 0 }; this.near = this.takes.map(() => 0); }
    const edge = (t, css) => { const e = document.createElement('span'); e.className = 'edge'; e.textContent = t; Object.assign(e.style, css); return e; };
    over.append(edge('Brighter', { right: '14px', top: `${this.cy - 6}px` }), edge('Darker', { left: '14px', top: `${this.cy - 6}px` }), edge('Denser', { left: '14px', top: '14px' }), edge('Sparser', { left: '14px', bottom: '14px' }));
    if (small) over.querySelectorAll('.edge').forEach(e => e.remove());
    this.tags = this.takes.map((t, i) => {
      const b = document.createElement('button'), [x, y] = this.px(t), s = document.createElement('small');
      b.className = 'tag'; b.textContent = t.take.name; s.textContent = t.take.about; b.append(s); b.style.left = `${x}px`; b.style.top = `${t.y < -0.12 ? y - this.r - (small ? 34 : 60) : y + this.r + 6}px`;
      b.onclick = () => this.glide(this.takes[i]); return b;
    });
    this.me = document.createElement('button'); this.me.className = 'me'; this.me.setAttribute('aria-label', '今の音。ドラッグか矢印キーで案へ引き寄せる'); this.me.style.width = this.me.style.height = `${this.own * 2.1}px`;
    this.me.onpointerdown = e => { this.me.setPointerCapture(e.pointerId); cancelAnimationFrame(this.run); const [x, y] = this.px(this.p); this.grab = [e.clientX - x, e.clientY - y]; };
    this.me.onpointermove = e => { if (this.grab) this.to((e.clientX - this.grab[0] - this.cx) / this.rx, (e.clientY - this.grab[1] - this.cy) / this.ry); };
    this.me.onpointerup = this.me.onpointercancel = () => { this.grab = null; };
    this.me.onkeydown = e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d) { e.preventDefault(); this.to(this.p.x + d[0] * 0.05, this.p.y + d[1] * 0.05); } if (e.key === 'Escape') this.glide({ x: 0, y: 0 }); };
    over.append(...this.tags, this.me);
    app.stage.onclick = e => { const r = app.stage.getBoundingClientRect(), t = this.takes.find(t => { const [x, y] = this.px(t); return Math.hypot(e.clientX - r.left - x, e.clientY - r.top - y) < this.r * 1.2; }); if (t && !e.target.closest('button')) this.glide(t); };
    app.stage.onpointermove = e => { const r = app.stage.getBoundingClientRect(); app.stage.style.cursor = this.takes.some(t => { const [x, y] = this.px(t); return Math.hypot(e.clientX - r.left - x, e.clientY - r.top - y) < this.r * 1.2; }) ? 'pointer' : ''; };
    this.move();
  }
  close() { cancelAnimationFrame(this.run); this.grab = null; const s = this.app.stage; s.onclick = s.onpointermove = null; s.style.cursor = ''; }
  far(n) { return 0.42 + 0.58 * n / this.most; }
  px({ x, y }) { return [this.cx + x * this.rx, this.cy + y * this.ry]; }
  to(x, y) { this.p = { x: Math.max(-1.06, Math.min(1.06, x)), y: Math.max(-1.1, Math.min(1.1, y)) }; this.pull(); }
  /** 札を押したら、途中の混ざり方も聞こえるようにゆっくり寄る */
  glide(t) {
    cancelAnimationFrame(this.run);
    const from = { ...this.p }, t0 = performance.now(), ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 900;
    const f = now => { const k = Math.min(1, (now - t0) / ms), e = k * k * (3 - 2 * k); this.to(from.x + (t.x - from.x) * e, from.y + (t.y - from.y) * e); if (k < 1) this.run = requestAnimationFrame(f); };
    this.run = requestAnimationFrame(f);
  }
  pull() {
    const { p } = this, d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), hit = this.takes.findIndex(t => d(p, t) < SNAP);
    if (d(p, { x: 0, y: 0 }) < SNAP) this.near = this.takes.map(() => 0);
    else if (hit >= 0) this.near = this.takes.map((_, i) => +(i === hit));
    else this.near = this.takes.map(t => Math.max(0, Math.min(1, 1 - (d(p, t) - SNAP) / (Math.hypot(t.x, t.y) - SNAP))));
    this.move();
    const s = hit >= 0 ? copy(this.takes[hit].take) : blend(this.base, this.takes.map(t => t.take), this.near);
    if (diff(this.app.heard[this.app.track], s).length) this.app.hear(this.app.track, s); else this.app.paint();
  }
  move() { const [x, y] = this.px(this.p); this.me.style.left = `${x}px`; this.me.style.top = `${y}px`; this.tags.forEach((b, i) => b.classList.toggle('near', this.near[i] > 0.5)); }
  label() { const top = this.near.map((n, i) => [n, this.takes[i].take.name]).filter(a => a[0] > 0.02).sort((a, b) => b[0] - a[0]).slice(0, 2); return top.length ? `${top.map(([n, t]) => `${t} ${Math.round(n * 100)}%`).join(' + ')} — ` : ''; }
  draw(tick) {
    const { app } = this, { c, track } = app;
    if (!tick) this.sand();
    const { g } = fit(app.front), head = app.now();
    this.takes.forEach(t => { const [x, y] = this.px(t); g.fillStyle = c.page; g.beginPath(); g.arc(x, y, this.r * 1.16, 0, 7); g.fill(); gear(g, x, y, this.r, track, t.take, t.take, c); });
    const [x, y] = this.px(this.p);
    g.fillStyle = c.page; g.beginPath(); g.arc(x, y, this.own * 1.12, 0, 7); g.fill(); g.lineWidth = 3; g.strokeStyle = c.ink; g.stroke();
    gear(g, x, y, this.own, track, this.base, app.heard[track], c, { head, hover: app.hover });
  }
  sand() {
    const { g, w, h } = fit(this.app.back), { c } = this.app, [ex, ey] = this.px(this.p), T = this.takes.map((t, i) => [...this.px(t), this.near[i]]), step = w < 700 ? 14 : 17;
    // 距離の輪。変化の数で目盛る
    g.font = `700 12px ${getComputedStyle(document.body).fontFamily}`; g.textBaseline = 'middle'; g.textAlign = 'center';
    const ring = [5, 10, 15, 20, 25, 30].filter(n => n <= this.most);
    // 引かれている磁石の周りが、青くにじむ
    for (const [x, y, k] of T) if (k > 0) { const R = this.r * 5, b = g.createRadialGradient(x, y, 0, x, y, R); b.addColorStop(0, c.glow); b.addColorStop(1, 'transparent'); g.globalAlpha = k * 0.6; g.fillStyle = b; g.fillRect(x - R, y - R, R * 2, R * 2); }
    g.globalAlpha = 1; g.lineCap = 'butt';
    let i = 0;
    for (let y0 = step / 2; y0 < h; y0 += step) for (let x0 = step / 2; x0 < w; x0 += step) {
      i++;
      const x = x0 + (noise(i) - 0.5) * step * 0.7, y = y0 + (noise(i + 5e3) - 0.5) * step * 0.7;
      if (Math.hypot(x - ex, y - ey) < this.own * 1.2 || T.some(t => Math.hypot(x - t[0], y - t[1]) < this.r * 1.3)) continue;
      const de = Math.hypot(x - ex, y - ey) ** 2; let fx = (x - ex) / de * 2.2, fy = (y - ey) / de * 2.2, blue = 0;
      for (const [tx, ty, k] of T) {
        const d = Math.hypot(tx - x, ty - y), q = 0.7 + k * 2.4; fx += (tx - x) / d / d * q; fy += (ty - y) / d / d * q;
        if (k > 0) { const lx = tx - ex, ly = ty - ey, s = Math.max(0, Math.min(1, ((x - ex) * lx + (y - ey) * ly) / (lx * lx + ly * ly || 1))), off = Math.hypot(x - ex - lx * s, y - ey - ly * s); blue = Math.max(blue, k * Math.exp(-off / 85)); }
      }
      const a = Math.atan2(fy, fx) + (noise(i + 9e3) - 0.5) * 0.16, l = step * (0.32 + Math.min(0.24, Math.hypot(fx, fy) * 9)) * (0.8 + noise(i + 3e3) * 0.4), near = blue > 0.22 + noise(i + 7e3) * 0.3;
      g.strokeStyle = near ? c.hot : c.soft; g.globalAlpha = near ? 1 : 0.8; g.lineWidth = near ? 3.4 : 2.2;
      g.beginPath(); g.moveTo(x - Math.cos(a) * l, y - Math.sin(a) * l); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    g.globalAlpha = 1;
    for (const n of ring) { const d = this.far(n); g.beginPath(); g.ellipse(this.cx, this.cy, d * this.rx, d * this.ry, 0, 0, 7); g.lineWidth = 1.5; g.strokeStyle = c.soft; g.setLineDash([2, 6]); g.stroke(); g.setLineDash([]); const lx = this.cx + Math.cos(-2.2) * d * this.rx, ly = this.cy + Math.sin(-2.2) * d * this.ry; g.fillStyle = c.field; g.fillRect(lx - 13, ly - 9, 26, 18); g.fillStyle = c.ink; g.fillText(n, lx, ly); }
    g.textAlign = 'left';
  }
}
