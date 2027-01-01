// 三つの見せ方と、シーケンスとコード。どれも同じ状態(kept と heard)を映す。
import { analyze } from '../src/lang/assist.js';
import { Transport } from '../src/runtime/transport.js';
import { openAudio } from '../src/runtime/audio.js';
import { NAMES, TRACKS, STEPS, copy, diff, code, song, span, tidy } from './model.js';
import { ink, fit } from './gear.js';
import { Field } from './field.js';
import { Core } from './core.js';
import { Grip } from './grip.js';

const $ = s => document.querySelector(s);
export const app = {
  track: 'bass', hover: null, c: ink(), past: [],
  kept: Object.fromEntries(NAMES.map(n => [n, copy(TRACKS[n].now)])),  // コードに書いてあるもの
  heard: Object.fromEntries(NAMES.map(n => [n, copy(TRACKS[n].now)])), // いま鳴っているもの
  stage: $('#stage'), over: $('#over'), back: $('#back'), front: $('#front'),
  /** 鳴らす形を替える。画面のどこで替えても、ここを通る */
  hear(track, s, when = 'now') { this.heard[track] = s; sound(when); paint(); },
  hoverAt(i) { if (this.hover !== i) { this.hover = i; paint(); } },
  now: () => transport && Math.max(0, transport.heard(audio.ctx.currentTime - lag()).pos),
  /** いま耳に届いているはずの曲の文字 */
  sounding: () => transport?.heard(audio.ctx.currentTime - lag()).program.text,
  what: text => { $('#what').textContent = text; },
  paint: () => paint(),
};
const VIEWS = {
  field: { name: 'Field', view: new Field(app), how: '中央の鉄を案へ引き寄せる。近づいた分だけ、音が一つずつ入れ替わる。距離は変化の数、向きは明るさと密度。' },
  core: { name: 'Core', view: new Core(app), how: '案を一つ重ねて見る。歯をなぞった所だけを、受け入れたり戻したりできる。' },
  grip: { name: 'Grip', view: new Grip(app), how: '触れて手を離したトラックだけを、Claude が 2 小節ごとに変えていく。いいと思ったら、もう一度触れて握る。' },
};
let at = null;
function show(name) {
  at?.view.close(); at = VIEWS[name]; app.view = name;
  app.stage.className = name; $('#bar').dataset.view = name; app.over.replaceChildren(); app.hover = null;
  for (const c of [app.back, app.front]) fit(c);
  $('#how').textContent = at.how; $('#tracks').hidden = name === 'grip'; $('#tracks').style.display = name === 'grip' ? 'none' : '';
  for (const b of $('#views').children) b.setAttribute('aria-pressed', b.dataset.id === name);
  at.view.open(); paint();
}
function choose(track) { if (app.view !== 'grip') revert(); app.track = track; marks(); if (app.view !== 'grip') { app.over.replaceChildren(); at.view.open(); } paint(); }
const marks = () => { for (const b of $('#tracks').children) b.setAttribute('aria-pressed', b.dataset.id === app.track); };
function revert() { app.heard[app.track] = copy(app.kept[app.track]); sound('now'); }
const button = (id, text, on) => { const b = document.createElement('button'); b.dataset.id = id; b.textContent = text; b.onclick = on; return b; };
$('#views').append(...Object.entries(VIEWS).map(([k, v]) => button(k, v.name, () => show(k))));
$('#tracks').append(...NAMES.map(n => button(n, n[0].toUpperCase() + n.slice(1), () => choose(n))));
$('#keep').onclick = () => { app.past.push([app.track, app.kept[app.track]]); app.kept[app.track] = copy(app.heard[app.track]); reopen(); app.what('Keep しました。ここが新しい中心になり、案との距離を測り直しています。'); };
$('#reset').onclick = () => { revert(); reopen(); };
$('#undo').onclick = () => { const [t, s] = app.past.pop(); app.track = t; app.kept[t] = s; revert(); marks(); reopen(); };
/** keep: 大きさや配色が変わっただけなら、選んだものと位置はそのまま */
function reopen(keep = false) { app.over.replaceChildren(); at.view.open(keep); paint(); }

/* ---------- 表示 ---------- */

let due = 0;
function paint() { cancelAnimationFrame(due); due = requestAnimationFrame(() => { at.view.draw(); seq(); text(); state(); }); }
/** 何がどう変わったかを、数で言う */
export function tally(list) {
  const n = k => list.filter(c => c.kind === k).length;
  return [n('add') && `足す ${n('add')}`, n('cut') && `消す ${n('cut')}`, n('move') && `動かす ${n('move')}`, ...list.filter(c => c.kind === 'param').map(c => `${c.key} ${tidy(c.from)} → ${tidy(c.to)}`)].filter(Boolean).join(' / ');
}
function state() {
  if (app.view === 'grip') return;
  const list = diff(app.kept[app.track], app.heard[app.track]);
  $('#keep').disabled = $('#reset').disabled = !list.length; $('#undo').disabled = !app.past.length;
  if (list.length) app.what(`${at.view.label?.() ?? ''}${tally(list)}`); else if (!$('#what').textContent.startsWith('Keep') || app.view === 'core') app.what('いまの形です。案は試作用に用意したもので、Claude はまだ呼んでいません。');
}
function text() {
  const box = $('#code'), out = [], only = app.view === 'grip' ? NAMES : [app.track, ...NAMES.filter(n => n !== app.track)];
  for (const n of only) {
    for (const [t, ch, cls] of code(n, app.heard[n], app.kept[n])) {
      if (!ch && !cls) { out.push(document.createTextNode(t)); continue; }
      const e = document.createElement(ch ? 'i' : 'span'); e.textContent = t; e.className = `${cls ?? ''} ${ch && !ch.to ? 'cut' : ''} ${ch && n === app.track && ch.i === app.hover && app.hover !== null ? 'hov' : ''}`; out.push(e);
    }
    out.push(document.createTextNode('\n'));
  }
  box.replaceChildren(...out);
}
/** 従来のシーケンス。同じ変化を、同じ色の約束で */
let rows = null;
function seq() {
  const { g, w, h } = fit($('#score')), c = app.c, left = w < 500 ? 62 : 84, cw = (w - left - 12) / STEPS, rh = h / NAMES.length;
  rows = { left, cw, rh }; g.textBaseline = 'middle';
  NAMES.forEach((n, r) => {
    const t = TRACKS[n], a = app.kept[n], b = app.heard[n], y = r * rh, on = n === app.track && app.view !== 'grip';
    if (on) { g.fillStyle = c.band; g.fillRect(0, y, w, rh); }
    g.fillStyle = c.ink; g.font = `800 14px ${getComputedStyle(document.body).fontFamily}`; g.fillText(n[0].toUpperCase() + n.slice(1), w < 500 ? 14 : 20, y + rh / 2);
    g.fillStyle = c.hair; for (let i = 0; i <= STEPS; i += 4) g.fillRect(left + i * cw, y, i % 16 ? 1 : 2, rh); g.fillRect(0, y + rh - 1, w, 1);
    const box = (i, m, len) => { const k = t.drum ? 0.5 : 1 - (m.d - t.low) / (t.high - t.low), nh = t.drum ? rh * 0.5 : Math.max(5, rh * 0.17); return [left + i * cw + 1.5, y + 4 + k * (rh - 8 - nh), len * cw - 3, nh]; };
    for (let i = 0; i < STEPS; i++) {
      const p = a.notes[i], q = b.notes[i], same = p && q && p.d === q.d && p.l === q.l;
      if (q) { g.fillStyle = same ? c.ink : c.hot; g.fillRect(...box(i, q, span(b.notes, i))); }
      if (p && !same) { const [x, yy, ww, hh] = box(i, p, span(a.notes, i)); g.strokeStyle = q ? c.soft : c.ink; g.lineWidth = 1.5; g.strokeRect(x + 0.75, yy + 0.75, ww - 1.5, hh - 1.5); }
    }
    if (on && app.hover !== null) { g.strokeStyle = c.ink; g.lineWidth = 2.5; g.strokeRect(left + app.hover * cw, y + 2, cw, rh - 4); }
  });
  const pos = app.now(); if (pos !== null) { g.fillStyle = c.hot; g.fillRect(left + (pos % 2) * 16 * cw, 0, 3, h); }
}
$('#score').onclick = e => { const n = NAMES[Math.floor(e.offsetY / rows.rh)]; if (n && n !== app.track && app.view !== 'grip') choose(n); };
$('#score').onpointermove = e => { const i = Math.floor((e.offsetX - rows.left) / rows.cw); app.hoverAt(app.view !== 'grip' && i >= 0 && i < STEPS && NAMES[Math.floor(e.offsetY / rows.rh)] === app.track ? i : null); };
$('#score').onpointerleave = () => app.hoverAt(null);

/* ---------- 音 ---------- */

let audio = null, transport = null, timer = 0, program = null, waiting = 0, opening = false;
const lag = () => audio.ctx.outputLatency || audio.ctx.baseLatency || 0;
function pump() {
  if (!transport) return;
  const { msg } = transport.schedule(audio.ctx.currentTime + (document.hidden ? 1.6 : 0.16));
  if (msg.events.length || msg.defs.length) audio.send(msg);
}
const make = prev => { const text = song(app.heard); return Object.assign(analyze(text, prev).program, { text }); };
/** 引き寄せている間は細かく変わるので、少しまとめて鳴らす */
function sound(when) {
  if (!transport) return;
  clearTimeout(waiting);
  const go = () => { if (!transport) return; program = make(program); transport.swap(program, when); pump(); };
  if (when === 'bar') go(); else waiting = setTimeout(go, 60);
}
$('#play').onclick = async () => {
  if (opening) return;
  if (transport) { clearInterval(timer); audio.send({ stop: true }); transport = null; document.body.classList.remove('on'); $('#play').setAttribute('aria-label', 'Play'); paint(); return; }
  opening = true;
  try { audio ??= await openAudio(); await audio.ctx.resume(); } catch (e) { app.what(`音を出せませんでした: ${e.message}`); return; } finally { opening = false; }
  program = make(null);
  transport = new Transport(program, audio.ctx.sampleRate, audio.ctx.currentTime + 0.12);
  document.body.classList.add('on'); $('#play').setAttribute('aria-label', 'Stop');
  pump(); timer = setInterval(pump, 25);
  const tick = () => { if (!transport) return; at.view.tick?.(app.now()); at.view.draw(true); seq(); requestAnimationFrame(tick); };
  tick();
};
addEventListener('keydown', e => { if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); $('#play').click(); } });
const recolor = () => { app.c = ink(); reopen(true); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', recolor);
new MutationObserver(recolor).observe(document.documentElement, { attributeFilter: ['data-theme'] });
let size = ''; new ResizeObserver(() => { const s = `${app.stage.clientWidth}x${app.stage.clientHeight}`; if (s !== size) { size = s; reopen(true); } }).observe(app.stage);
marks(); show('field');
document.fonts?.ready.then(paint);
window.lab = app; // 確認用
