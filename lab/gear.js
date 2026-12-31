// 音の形。2 小節を一周に巻き、音を歯にする。高い音ほど外へ伸び、中央の穴は明るい音色ほど開く。
// 色の約束はどの画面でも同じ: 青 = 新しく来たもの、輪郭だけ = 消えたもの、鉄 = 変わらないもの。
import { STEPS, TRACKS, span, openness } from './model.js';

const UP = -Math.PI / 2, ARC = (Math.PI * 2) / STEPS;
export function ink() {
  const s = getComputedStyle(document.documentElement), g = k => s.getPropertyValue(`--${k}`).trim();
  return Object.fromEntries(['page', 'field', 'band', 'ink', 'soft', 'line', 'hair', 'hot', 'glow', 'on-hot'].map(k => [k, g(k)]));
}
export function fit(canvas) {
  const r = canvas.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), w = Math.round(r.width * d), h = Math.round(r.height * d);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const g = canvas.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, r.width, r.height);
  return { g, w: r.width, h: r.height };
}
const reach = (track, n) => { const t = TRACKS[track]; return t.drum ? 0.78 : 0.3 + 0.7 * Math.max(0, Math.min(1, (n.d - t.low) / (t.high - t.low))); };
export const R0 = 0.44;
function tooth(g, r, track, i, n, len) {
  const a = UP + i * ARC + 0.02, b = UP + (i + len) * ARC - 0.035, r0 = r * R0, r1 = r0 + (r - r0) * reach(track, n);
  g.beginPath(); g.arc(0, 0, r1, a, b); g.arc(0, 0, r0, b, a, true); g.closePath();
}
/** was から now への変化を重ねて描く。open: まだ受け入れていない変化の列 */
export function gear(g, x, y, r, track, was, now, c, { head = null, offered = [], hover = null, solid = c.ink, mark = c.hot } = {}) {
  if (r < 6) return; // 画面の切り替わりで、一瞬だけ場所がないことがある
  g.save(); g.translate(x, y); g.lineJoin = 'miter';
  const thin = Math.max(1, r / 90);
  if (r > 60) { g.strokeStyle = c.hair; g.lineWidth = 1; for (let i = 0; i < STEPS; i += 4) { const a = UP + i * ARC, k = i % 16 ? 1 : 1.07; g.beginPath(); g.moveTo(Math.cos(a) * r * R0, Math.sin(a) * r * R0); g.lineTo(Math.cos(a) * r * k, Math.sin(a) * r * k); g.stroke(); } }
  for (let i = 0; i < STEPS; i++) {
    const a = was.notes[i], b = now.notes[i], same = a && b && a.d === b.d && a.l === b.l;
    if (b) { tooth(g, r, track, i, b, span(now.notes, i)); g.fillStyle = same ? solid : mark; g.fill(); }
    if (a && !same) { tooth(g, r, track, i, a, span(was.notes, i)); g.strokeStyle = b ? c.soft : solid; g.lineWidth = thin * 1.3; g.stroke(); }
  }
  g.setLineDash([4, 3]);
  for (const o of offered) if (o.kind !== 'param') { const n = o.to ?? o.from; tooth(g, r, track, o.i, n, Math.min(n.l, STEPS - o.i)); g.strokeStyle = mark; g.lineWidth = 2; g.stroke(); }
  g.setLineDash([]);
  if (hover !== null) { tooth(g, r * 1.03, track, hover, { d: 99, l: 1 }, 1); g.strokeStyle = solid; g.lineWidth = 2.5; g.stroke(); }
  // 中央の絞り
  const q = r * R0 * 0.86, before = q * openness(track, was), after = q * openness(track, now), moved = Math.abs(before - after) > 0.6;
  g.beginPath(); g.arc(0, 0, q, 0, Math.PI * 2); g.moveTo(after, 0); g.arc(0, 0, after, 0, Math.PI * 2); g.fillStyle = moved ? mark : solid; g.fill('evenodd');
  if (moved) { g.beginPath(); g.arc(0, 0, before, 0, 7); g.strokeStyle = before > after ? c['on-hot'] : solid; g.lineWidth = thin * 1.5; g.stroke(); }
  if (head !== null) { const a = UP + (head / 2 % 1) * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a) * r * R0 * 0.9, Math.sin(a) * r * R0 * 0.9); g.lineTo(Math.cos(a) * r * 1.1, Math.sin(a) * r * 1.1); g.lineWidth = Math.max(2, r / 34); g.strokeStyle = c.page; g.stroke(); g.lineWidth = Math.max(1.5, r / 60); g.strokeStyle = solid; g.stroke(); }
  g.restore();
}
/** 歯車の上の点が、何歩目か。外れていれば null */
export function stepAt(dx, dy, r) {
  const d = Math.hypot(dx, dy);
  if (d < r * R0 * 0.95 || d > r * 1.12) return null;
  return Math.floor((((Math.atan2(dy, dx) - UP) / ARC) % STEPS + STEPS) % STEPS);
}
