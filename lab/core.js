// 切断面。案を一つ選んで重ね、変化を一本ずつ受け入れたり戻したりする。
import { TRACKS, diff, apply, copy, tidy } from './model.js';
import { gear, fit, stepAt } from './gear.js';

export class Core {
  constructor(app) { this.app = app; }
  open(keep = false) {
    const { app } = this, { over, stage } = app, T = TRACKS[app.track], W = stage.clientWidth, H = stage.clientHeight, small = W < 700;
    this.base = app.kept[app.track];
    if (!keep) { this.list = diff(this.base, app.heard[app.track]); this.on = new Set(this.list); this.pick = T.takes.find(t => this.list.length && !diff(app.heard[app.track], t).length) ?? null; } // 磁場で混ぜた形を持ち込めば、それを一本ずつ見られる
    const top = small ? 84 : 0, bottom = small ? 150 : 0;
    this.x = W / 2; this.y = top + (H - top - bottom) / 2; this.r = Math.min((H - top - bottom) / 2 - 24, W / 2 - (small ? 24 : W < 980 ? 200 : 262));
    const p = document.createElement('div'); p.id = 'pickers';
    this.pickers = T.takes.map(t => {
      const b = document.createElement('button'), cv = document.createElement('canvas'), s = document.createElement('span'), a = document.createElement('small');
      s.textContent = t.name; a.textContent = t.about; s.append(a); b.append(cv, s); b.setAttribute('aria-pressed', 'false');
      b.onclick = () => { this.pick = t; this.list = diff(this.base, t); this.on = new Set(this.list); this.send(); }; b._cv = cv; b._t = t; return b;
    });
    p.append(...this.pickers);
    this.groups = document.createElement('div'); this.groups.id = 'groups';
    over.append(p, this.groups);
    for (const b of this.pickers) { const { g, w } = fit(b._cv); gear(g, w / 2, w / 2, w * 0.45, app.track, b._t, b._t, app.c); }
    stage.onpointerdown = e => { const i = this.at(e), c = this.list.find(c => c.i === i && i !== null); if (e.target.closest('button') || !c) return; stage.setPointerCapture(e.pointerId); this.brush = !this.on.has(c); this.wipe(c); };
    stage.onpointermove = e => { const i = this.at(e); app.hoverAt(i); if (this.brush !== null && this.brush !== undefined) { const c = this.list.find(c => c.i === i && i !== null); if (c) this.wipe(c); } stage.style.cursor = this.list.some(c => c.i === i && i !== null) ? 'pointer' : ''; };
    stage.onpointerup = stage.onpointercancel = () => { this.brush = null; };
    stage.onpointerleave = () => app.hoverAt(null);
    this.panel();
  }
  close() { const s = this.app.stage; s.onpointerdown = s.onpointermove = s.onpointerup = s.onpointercancel = s.onpointerleave = null; s.style.cursor = ''; }
  at(e) { const r = this.app.stage.getBoundingClientRect(); return stepAt(e.clientX - r.left - this.x, e.clientY - r.top - this.y, this.r); }
  wipe(c) { if (this.on.has(c) === this.brush) return; if (this.brush) this.on.add(c); else this.on.delete(c); this.send(); }
  send() { this.panel(); this.app.hear(this.app.track, this.on.size === this.list.length && this.pick ? copy(this.pick) : apply(this.base, [...this.on])); }
  /** 変化を種類ごとにまとめて、受け入れる・戻す */
  panel() {
    for (const b of this.pickers) { const on = b._t === this.pick; if (b.getAttribute('aria-pressed') !== String(on)) { b.setAttribute('aria-pressed', on); const { g, w } = fit(b._cv), c = this.app.c; gear(g, w / 2, w / 2, w * 0.45, this.app.track, b._t, b._t, c, { solid: on ? c['on-hot'] : c.ink }); } }
    const rows = [['Added', c => c.kind === 'add'], ['Removed', c => c.kind === 'cut'], ['Moved', c => c.kind === 'move'], ...this.list.filter(c => c.kind === 'param').map(c => [c.key, d => d === c, `${tidy(c.from)} → ${tidy(c.to)}`])];
    const keep = document.activeElement?.closest?.('#groups') ? [...this.groups.children].indexOf(document.activeElement) : -1;
    const out = rows.map(([name, f, val]) => {
      const mine = this.list.filter(f), on = mine.filter(c => this.on.has(c)).length;
      if (!mine.length) return null;
      const b = document.createElement('button'), n = document.createElement(val ? 'span' : 'b'); b.textContent = name; n.textContent = val ?? (on === mine.length ? on : `${on}/${mine.length}`); if (val) n.className = 'val'; b.append(n);
      b.setAttribute('aria-pressed', on === mine.length ? 'true' : on ? 'mixed' : 'false');
      b.onclick = () => { const all = on === mine.length; mine.forEach(c => (all ? this.on.delete(c) : this.on.add(c))); this.send(); };
      return b;
    }).filter(Boolean);
    const p = document.createElement('p'); p.textContent = this.list.length ? '押すと種類ごとに戻せます。破線は、戻してある変化です。' : '左から案を選ぶと、変化がここに並びます。';
    this.groups.replaceChildren(...out, p); this.groups.children[keep]?.focus?.();
  }
  draw(tick) {
    const { app } = this, c = app.c, { g } = fit(app.front);
    if (!tick) fit(app.back);
    gear(g, this.x, this.y, this.r, app.track, this.base, app.heard[app.track], c, { head: app.now(), hover: app.hover, offered: this.list.filter(x => !this.on.has(x)) });
  }
  label() { return this.pick ? `${this.pick.name} ${this.on.size}/${this.list.length} — ` : ''; }
}
