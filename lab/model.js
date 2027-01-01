// 曲と案を「音の集まり」として持ち、違いを一つずつの変化に分ける。
// 見せ方がどれでも、扱うのはこの変化の列だけ。だから途中まで、一部だけ、混ぜる、ができる。

export const STEPS = 32; // 2 小節
/** "0 _ . 7" の形から、歩ごとの音へ。_ は前の音を伸ばす */
function read(a, b = a) {
  const out = Array(STEPS).fill(null);
  let last = null;
  [a, b].flatMap(s => (s.includes(' ') ? s.trim().split(/\s+/) : [...s])).forEach((t, i) => {
    if (t === '_') { if (last !== null) out[last].l++; return; }
    if (t === '.') { last = null; return; }
    out[i] = { d: t === 'x' ? 0 : Number(t), l: 1 }; last = i;
  });
  return out;
}

/** bright: 明るさを決める値の名前。range: その値の端から端。low/high: 描くときの高さの範囲 */
export const TRACKS = {
  kick: { drum: true, voice: 'bd', bright: 'tune', range: [38, 80], tail: 'gain 0.9', now: { notes: read('x...x...x...x...', 'x...x...x...x..x'), p: { tune: 48, length: 0.4 } }, takes: [
    { name: 'Half', about: '半分の速さに落とす', notes: read('x.........x.....', 'x......x..x.....'), p: { tune: 42, length: 0.75 } },
    { name: 'Broken', about: '頭を外して前のめりに', notes: read('x..x..x...x..x..', 'x..x..x...x.x..x'), p: { tune: 52, length: 0.34 } },
    { name: 'Gallop', about: '裏に細かい連打を足す', notes: read('x..xx..xx..xx..x', 'x..xx..xx..xx.xx'), p: { tune: 62, length: 0.22 } },
    { name: 'Lone', about: '小節の頭だけ残す', notes: read('x...............', 'x.............x.'), p: { tune: 40, length: 0.9 } },
  ] },
  hat: { drum: true, voice: 'hh', bright: 'tone', range: [3000, 12000], tail: 'gain 0.55 | pan 0.15', now: { notes: read('..x...x...x...x.', '..x...x...x...xx'), p: { tone: 8000, length: 0.09 } }, takes: [
    { name: 'Stream', about: '途切れない16分にする', notes: read('xxxxxxxxxxxxxxxx'), p: { tone: 9500, length: 0.05 } },
    { name: 'Triplet', about: '3つ刻みで拍からずらす', notes: read('x..x..x..x..x..x', '..x..x..x..x..x.'), p: { tone: 7000, length: 0.07 } },
    { name: 'Wash', about: '数を減らして長く伸ばす', notes: read('....x.......x...'), p: { tone: 5000, length: 0.5 } },
    { name: 'Glass', about: '高く短く、所々だけ', notes: read('..x..x....x..x..', '..x..x....x.x.x.'), p: { tone: 11500, length: 0.03 } },
  ] },
  bass: { voice: 'acid', bright: 'cut', range: [150, 2400], low: -2, high: 9, tail: 'oct -2 | glide 0.04 | gain 0.8', now: { notes: read('0 . 0 0 . 0 0 . 0 . 0 0 . 7 0 .', '0 . 0 0 . 0 0 . 0 . 0 0 . 1 7 .'), p: { cut: 500, len: 0.7 } }, takes: [
    { name: 'Sink', about: '沈めて、間を空ける', notes: read('0 _ _ _ . . . 0 _ _ . . . . . .', '0 _ _ _ . . . 0 _ _ . . 1 _ _ .'), p: { cut: 210, len: 0.95 } },
    { name: 'Run', about: '休みを埋めて走らせる', notes: read('0 0 7 0 0 0 7 0 0 1 0 7 0 0 7 1', '0 0 7 0 0 0 7 0 0 1 0 7 3 1 7 1'), p: { cut: 640, len: 0.5 } },
    { name: 'Flip', about: '表を空けて裏だけで鳴らす', notes: read('. . 0 . . . 0 . . . 0 . . 3 0 .', '. . 0 . . . 0 . . . 0 . . 1 0 .'), p: { cut: 900, len: 0.6 } },
    { name: 'Climb', about: '開きながら駆け上がる', notes: read('0 . 0 3 . 0 5 . 0 . 7 3 . 8 7 5', '0 . 0 3 . 0 5 . 7 8 7 5 7 8 7 9'), p: { cut: 1900, len: 0.65 } },
  ] },
  chord: { voice: 'stab', bright: 'lpf', range: [500, 6000], low: -3, high: 8, tail: 'chord 3 | duck kick 0.6 0.2 | echo 0.3 | room 0.3 | gain 0.8', now: { notes: read('. . 0 . . 0 . . . . 0 . . . 0 .', '. . 5 . . 5 . . . . 6 . . . 6 .'), p: { lpf: 1800, len: 1 } }, takes: [
    { name: 'Hold', about: '刻みをやめて長く敷く', notes: read('0 _ _ _ _ _ _ _ _ _ _ _ _ _ _ _', '5 _ _ _ _ _ _ _ 6 _ _ _ _ _ _ _'), p: { lpf: 900, len: 1 } },
    { name: 'Skip', about: '裏拍だけの短い一打に', notes: read('. . . . 0 . . . . . . . 0 . . .', '. . . . 5 . . . . . . . 6 . . .'), p: { lpf: 2600, len: 0.5 } },
    { name: 'Rise', about: '同じ刻みで高く開く', notes: read('. . 0 . . 2 . . . . 4 . . . 2 .', '. . 5 . . 7 . . 5 . 6 . 7 . 8 .'), p: { lpf: 5200, len: 1.1 } },
    { name: 'Swarm', about: '細かく敷きつめる', notes: read('0 . 0 0 . 0 0 . 0 0 . 0 0 . 0 0', '5 . 5 5 . 5 5 . 6 6 . 6 6 . 6 6'), p: { lpf: 1300, len: 0.6 } },
  ] },
};
export const NAMES = Object.keys(TRACKS);
export const copy = s => ({ notes: s.notes.map(n => n && { ...n }), p: { ...s.p } });

/** 音が次の音に当たるまでの、実際の長さ */
export function span(notes, i) {
  let l = 1;
  while (l < notes[i].l && i + l < STEPS && !notes[i + l]) l++;
  return l;
}
/** a から b への変化。add 足す / cut 消す / move 高さか長さを変える / param 音色の値 */
export function diff(a, b) {
  const out = [];
  for (let i = 0; i < STEPS; i++) {
    const x = a.notes[i], y = b.notes[i];
    if (!x && y) out.push({ kind: 'add', i, to: y });
    else if (x && !y) out.push({ kind: 'cut', i, from: x });
    else if (x && (x.d !== y.d || x.l !== y.l)) out.push({ kind: 'move', i, from: x, to: y });
  }
  for (const k of Object.keys(a.p)) if (tidy(a.p[k]) !== tidy(b.p[k])) out.push({ kind: 'param', key: k, from: a.p[k], to: b.p[k] });
  return out;
}
export function apply(a, list) {
  const s = copy(a);
  for (const c of list) if (c.kind === 'param') s.p[c.key] = c.to; else s.notes[c.i] = c.to ? { ...c.to } : null;
  return s;
}
/** 拍の弱い所ほど先に変わる。強い所は最後まで残り、曲の骨が保たれる */
const weight = i => (i % 16 === 0 ? 4 : i % 8 === 0 ? 3 : i % 4 === 0 ? 2 : i % 2 === 0 ? 1 : 0) + ((i * 7) % 5) / 10;
export const ordered = list => list.filter(c => c.kind !== 'param').sort((a, b) => weight(a.i) - weight(b.i));
/** 案ごとの近さ(0〜1)に応じて混ぜる */
export function blend(base, takes, near) {
  const s = copy(base), best = Array(STEPS).fill(0), sum = Math.max(1, near.reduce((a, b) => a + b, 0));
  takes.forEach((t, k) => {
    const list = diff(base, t);
    ordered(list).forEach((c, n, all) => { if (near[k] >= (n + 0.6) / all.length && near[k] > best[c.i]) { best[c.i] = near[k]; s.notes[c.i] = c.to ? { ...c.to } : null; } });
    for (const c of list) if (c.kind === 'param') s.p[c.key] *= (c.to / c.from) ** (near[k] / sum);
  });
  return s;
}
const count = s => s.notes.filter(Boolean).length;
/** 案の置き場所。向きは明るさと密度、離れ具合は変化の数 */
export function place(track, base, take) {
  const t = TRACKS[track], n = diff(base, take).length;
  const x = Math.log2(take.p[t.bright] / base.p[t.bright]) / 1.3, y = -Math.log2(count(take) / Math.max(1, count(base))) / 0.9;
  return { n, angle: Math.hypot(x, y) < 0.03 ? -Math.PI / 4 : Math.atan2(y, x) };
}
export const openness = (track, s) => { const { bright, range: [a, b] } = TRACKS[track]; return Math.max(0.06, Math.min(1, Math.log(s.p[bright] / a) / Math.log(b / a))); };
export const tidy = v => (v >= 100 ? Math.round(v / 10) * 10 : v >= 10 ? Math.round(v) : Math.round(v * 100) / 100);

/** 状態をコードにする。part は [文字, 変化] の列で、つなげるとそのまま演奏できる文字になる */
export function code(track, s, was = s) {
  const t = TRACKS[track], out = [[`${track}: `, null, 'name'], ['<', null]], ch = new Map(diff(was, s).map(c => [c.i ?? c.key, c]));
  for (let bar = 0; bar < 2; bar++) {
    if (bar) out.push([`\n${' '.repeat(track.length + 3)}`, null]);
    out.push(['[', null]);
    let left = 0;
    for (let k = 0; k < 16; k++) {
      const i = bar * 16 + k, n = s.notes[i];
      if (n) left = span(s.notes, i); else if (left > 0 && k === 0) left = Math.max(0, left);
      const tok = n ? (t.drum ? 'x' : String(n.d)) : left > 0 && k > 0 ? '_' : '.';
      if (left > 0) left--;
      if (k && (!t.drum || k % 4 === 0)) out.push([' ', null]);
      out.push([tok, ch.get(i) ?? null]);
    }
    out.push([']', null]);
  }
  out.push([`>\n  | ${t.voice}`, null]);
  for (const [k, v] of Object.entries(s.p)) out.push([` | ${k} `, null], [String(tidy(v)), ch.get(k) ?? null, 'num']);
  out.push([` | ${t.tail}`, null]);
  return out;
}
const HEAD = 'tempo 126\nscale a phrygian\necho 3/16 0.45\n\n';
export const song = states => HEAD + NAMES.map(n => code(n, states[n]).map(p => p[0]).join('')).join('\n') + '\n';
