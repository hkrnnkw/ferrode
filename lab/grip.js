// 握る。手を離したトラックだけが動き続け、握ると止まる。頼む・選ぶの代わりに、任せる・止める。
import { NAMES, TRACKS, diff, apply, ordered, copy } from './model.js';
import { gear, fit } from './gear.js';
import { tally } from './lab.js';

const SIZE = 4; // 一度に変える音の数
export class Grip {
  constructor(app) { this.app = app; this.loose = new Set(['bass']); this.past = Object.fromEntries(NAMES.map(n => [n, []])); this.goal = {}; this.turn = null; this.next = null; }
  open() {
    const { app } = this, box = document.createElement('div'); box.className = 'cells';
    for (const n of NAMES) if (diff(app.kept[n], app.heard[n]).length) app.kept[n] = copy(app.heard[n]); // 別の画面から来たら、鳴っている形から始める
    this.cells = NAMES.map(n => {
      const cell = document.createElement('div'), cap = document.createElement('div'), name = document.createElement('span'), st = document.createElement('span'), b = document.createElement('button'), cv = document.createElement('canvas'), past = document.createElement('div');
      cell.className = 'cell'; name.textContent = n[0].toUpperCase() + n.slice(1); cap.className = 'cap'; cap.append(name, st); b.className = 'body'; b.append(cv); past.className = 'past'; cell.append(cap, b, past);
      b.onclick = () => { if (this.loose.has(n)) { this.loose.delete(n); app.what(`${name.textContent} を握りました。この形で残ります。`); } else { this.loose.add(n); app.what(app.now() === null ? '再生すると、2 小節ごとに変わり始めます。' : `${name.textContent} から手を離しました。次の区切りから変わります。`); } this.look(); app.paint(); };
      return { n, cell, b, cv, st, past };
    });
    box.append(...this.cells.map(c => c.cell)); app.over.append(box); this.look();
    app.what('Bass だけ、手を離してあります。再生すると 2 小節ごとに変わります。');
  }
  close() { this.next = null; this.turn = null; for (const n of NAMES) this.app.kept[n] = copy(this.app.heard[n]); }
  look() {
    for (const { n, cell, b, st, past } of this.cells) {
      const free = this.loose.has(n); cell.classList.toggle('loose', free); b.setAttribute('aria-pressed', !free); b.setAttribute('aria-label', `${n} を${free ? '握って止める' : '離して任せる'}`); st.textContent = free ? 'Loose' : 'Held';
      const list = this.past[n];
      if (!list.length) { const s = document.createElement('span'); s.textContent = '通ってきた形がここに残ります'; past.replaceChildren(s); continue; }
      past.replaceChildren(...list.slice(-6).map(s => { const p = document.createElement('button'), cv = document.createElement('canvas'); p.setAttribute('aria-label', 'この形に戻して握る'); p.title = 'この形に戻して握る'; p.append(cv); p.onclick = () => { this.loose.delete(n); this.next = null; this.app.kept[n] = copy(s); this.app.hear(n, copy(s)); this.look(); }; p._s = s; return p; }));
      for (const p of past.children) { const { g, w } = fit(p.firstChild); gear(g, w / 2, w / 2, w * 0.46, n, p._s, p._s, this.app.c); }
    }
  }
  /** 目標の案へ数音ずつ歩き、着いたら次の案へ向かう。変化はいつも一度に聞き取れる量 */
  step(n) {
    const now = this.app.heard[n], T = TRACKS[n], all = [...T.takes, T.now];
    let list = diff(now, this.goal[n] ?? now);
    if (!list.length) { const k = Math.floor(Math.random() * all.length); this.goal[n] = all[k]; list = diff(now, this.goal[n]); if (!list.length) { this.goal[n] = all[(k + 1) % all.length]; list = diff(now, this.goal[n]); } }
    const notes = ordered(list), left = Math.ceil(notes.length / SIZE), some = notes.slice(0, SIZE);
    const p = list.filter(c => c.kind === 'param').map(c => ({ ...c, to: left <= 1 ? c.to : c.from * (c.to / c.from) ** (1 / left) }));
    return apply(now, [...some, ...p]);
  }
  tick(pos) {
    const turn = Math.floor(pos / 2);
    if (this.turn === null || turn < this.turn) this.turn = turn;
    // 音は次の小節の頭に予約し、絵はそれが聞こえた時に替える
    if (!this.next && pos % 2 > 1.55 && this.loose.size && this.asked !== turn) {
      this.asked = turn; this.next = Object.fromEntries([...this.loose].map(n => [n, this.step(n)]));
      const shown = { ...this.app.heard }; Object.assign(this.app.heard, this.next); this.app.hear(NAMES[0], this.app.heard[NAMES[0]], 'bar'); this.app.heard = shown;
    }
    if (turn !== this.turn) {
      this.turn = turn;
      for (const n of NAMES) if (!this.next?.[n]) this.app.kept[n] = copy(this.app.heard[n]); // 前の回の変化は、もう新しくない
      if (this.next) {
        const said = [];
        for (const [n, s] of Object.entries(this.next)) { this.past[n].push(copy(this.app.heard[n])); this.past[n] = this.past[n].slice(-8); this.app.kept[n] = this.app.heard[n]; this.app.heard[n] = s; said.push(`${n[0].toUpperCase() + n.slice(1)}: ${tally(diff(this.app.kept[n], s))}`); }
        this.next = null; this.look(); this.app.what(said.join('　'));
      }
      this.app.paint();
    }
  }
  draw() {
    const { app } = this, head = app.now();
    for (const { n, cv } of this.cells) { const { g, w, h } = fit(cv), r = Math.min(w, h) / 2 - 27; gear(g, w / 2, h / 2, r, n, app.kept[n], app.heard[n], app.c, { head }); if (!this.loose.has(n)) { g.strokeStyle = app.c.ink; g.lineWidth = 5; for (const k of [-1, 1]) { g.beginPath(); g.arc(w / 2, h / 2, r + 10, (k < 0 ? Math.PI : 0) - 0.55, (k < 0 ? Math.PI : 0) + 0.55); g.stroke(); } } }
  }
}
