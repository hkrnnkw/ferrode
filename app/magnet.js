// 磁石の画面。いまの音を中央の鉄とし、Claude の案を周りの磁石として置く。
// 円を動かせば、左右で音の明るさ、上下で音の数が、その場で変わる。同じ位置のまま頼めば、その方向の案が返る。
// 案に近づいた分だけ音が入れ替わり、Keep を押すまで曲の文字は変わらない。
// 置き場所は、鳴らして測った明るさ(左右)と音の数(上下)で決め、変化の多い案ほど遠くに置く。

import { ICONS } from './icons.js';
import { lang, join } from './say.js';
import { F } from '../src/core/fraction.js';
import { renderSteps } from '../src/runtime/render.js';
import { wishOf, PARTS, TAKES, prompt, readTakes, checkTake, placeTake, splice, lean } from './ask.js';
import { analyze } from '../src/lang/assist.js';
import { Sand } from './sand.js';
import { dial, shape, compare, range, TURN } from './dial.js';

const SIDES = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
const WORDS = { left: 'Darker', right: 'Brighter', up: 'Busier', down: 'Simpler' };
const EMPTY = { events: () => [] };
const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
};
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** そのトラックだけを鳴らして、明るさ(高い成分の割合)と音の数を測る */
async function listen(program, name) {
  const t = program.tracks.get(name);
  const solo = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
  const rate = 22050;
  Object.assign(solo, {
    _controls: undefined,
    song: null,
    anySolo: false,
    order: [name],
    tracks: new Map([
      [name, { ...t, mute: false, solo: false, route: { ...t.route, to: null, sends: [], duck: null } }],
    ]),
  });
  const count = program.events(F(0), F(4), { all: true, curves: false }).filter(e => e.track === name).length;
  const it = renderSteps(solo, { bars: TURN, sampleRate: rate, tail: 0 });
  let s = it.next();
  let at = performance.now();
  while (!s.done) {
    if (performance.now() - at > 10) {
      await new Promise(r => setTimeout(r));
      at = performance.now();
    }
    s = it.next();
  }
  const x = s.value.left;
  let all = 0;
  let edge = 0;
  for (let i = 1; i < x.length; i++) {
    all += x[i] * x[i];
    edge += (x[i] - x[i - 1]) ** 2;
  }
  return { count, bright: all > 1e-6 ? Math.sqrt(edge / all) : null };
}

export class Magnet {
  /**
   * base() は鳴っている曲の文字、line(name) はトラックのいまの文、scene() はいまの場面、draw() は { program, pos, live }。
   * hear(文 か null, 名前, where) は試聴、keep(take, where) は採用
   */
  constructor(box, bar, hooks) {
    Object.assign(this, {
      box,
      bar,
      hooks,
      sample: null,
      name: null,
      where: {},
      takes: [],
      near: [],
      p: [0, 0],
      force: [0, 0],
      strange: 0.25,
      busy: null,
      asked: null,
      wait: 0,
      hold: null,
      shown: false,
      still: true,
      run: 0,
    });
    this.tabs = el('div', 'tabs');
    this.chips = el('div', 'chips');
    this.stage = el('div', 'stage');
    this.labels = el('div', 'labels');
    this.tabs.setAttribute('role', 'group');
    this.tabs.setAttribute('aria-label', 'Track');
    const back = el('canvas', 'sand');
    this.front = el('canvas', 'dials');
    this.g = this.front.getContext('2d');
    this.me = el('button', 'me');
    this.pct = el('b');
    this.me.append(this.pct);
    this.compass = Object.entries(WORDS).map(([side, label]) => {
      const b = el('button', `side ${side}`, label);
      b.onclick = () => this.nudge(side);
      return b;
    });
    this.odd = Object.assign(el('input'), { type: 'range', min: 0, max: 100, value: 25 });
    this.odd.title = 'Left stays close to the current sound. The further right, the further away';
    this.level = el('output', '', '25');
    const fill = () => {
      this.level.textContent = this.odd.value;
      this.slope.style.setProperty('--v', `${this.odd.value}%`);
    };
    this.slope = el('span', 'slope', this.odd);
    fill();
    this.odd.oninput = () => {
      fill();
      this.strange = this.odd.value / 100;
      this.hooks.say(`Strange ${this.odd.value}. The higher it is, the further the takes go from the current sound`);
      this.paint();
    };
    this.seek = el('button', 'seek');
    this.seek.onclick = () => this.ask();
    this.stage.append(back, this.front, ...this.compass, this.me, this.labels);
    box.append(
      el(
        'div',
        'rail',
        this.tabs,
        el('div', 'wish', this.chips, el('label', 'odd', 'Strange', this.slope, this.level), this.seek),
      ),
      this.stage,
    );
    this.code = el('code', 'line');
    this.drop = el('button', 'drop');
    this.drop.innerHTML = ICONS.reset;
    this.drop.title = 'Back to the current sound (Esc)';
    this.drop.setAttribute('aria-label', 'Reset');
    this.ok = el('button', 'keep', 'Keep');
    this.ok.insertAdjacentHTML('afterbegin', ICONS.keep);
    this.ok.onclick = () => this.keep();
    this.drop.onclick = () => this.glide([0, 0]);
    bar.append(this.code, this.drop, this.ok);
    this.sand = new Sand(back);
    this.grab();
    new ResizeObserver(() => {
      if (this.shown) {
        this.measure();
        this.paint();
      }
    }).observe(this.stage);
    const recolor = () => {
      this.c = null;
      this.paint();
    };
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', recolor);
    new MutationObserver(recolor).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  }

  /** 円に触れているか、滑っている途中か */
  get touched() {
    return !!this.hold || performance.now() - (this.stir ?? -1e4) < 300;
  }
  get moved() {
    return this.near.some(n => n >= 0.03) || this.force.some(Boolean);
  }

  /** この画面を開いた・閉じた。閉じても、寄せた音はそのまま鳴り続ける */
  view(on) {
    this.shown = on;
    if (on) {
      this.list();
      this.measure();
      this.paint();
    }
  }

  /** name があればそのトラックの変奏、なければ新しいパート。brief があれば、すぐに頼む */
  show({ name = null, brief = '', after = null } = {}) {
    if (name && name === this.name && !brief) {
      this.paint();
      return;
    }
    this.stop();
    this.home();
    Object.assign(this, {
      name,
      brief,
      where: { after },
      takes: [],
      near: [],
      force: [0, 0],
      asked: null,
      own: null,
      line: name && this.hooks.line(name),
    });
    this.list();
    this.layout();
    if (brief) this.ask('Again', '');
    else
      this.hooks.say(
        name
          ? 'Pull the disc and the sound changes at once. Takes asks Claude to go further in that direction'
          : 'Choose a role, and Claude places four takes of a new part',
      );
  }

  /** 曲の側が変わった。試聴は終わっているので中央に戻し、案は新しい曲に合わせて置き直す */
  settle() {
    if (this.keeping) return;
    this.home(true);
    if (this.name && !this.hooks.line(this.name)) {
      this.stop();
      Object.assign(this, { name: null, takes: [] });
    }
    this.rebase();
  }
  rebase() {
    const src = this.hooks.base();
    const line = this.name && this.hooks.line(this.name);
    const changed = this.line !== line;
    this.line = line;
    this.takes = this.takes
      .map(t => ({ ...t, ...checkTake(src, t, { name: this.name, files: this.hooks.files(), ...this.where }) }))
      .filter(t => t.code !== line);
    if (this.shown) this.list();
    this.layout();
    if (changed && line && this.takes.length) this.remeasure();
  }
  /** 中央へ戻す。quiet なら音はもう戻っている */
  home(quiet = false) {
    cancelAnimationFrame(this.run);
    const was = this.moved;
    this.p = [0, 0];
    this.force = [0, 0];
    this.near = this.takes.map(() => 0);
    if (was && !quiet) this.hooks.hear(null);
    this.told();
  }
  stop() {
    this.busy?.abort();
    this.busy = null;
  }

  /* ---------- 頼む ---------- */

  /** 引数がなければ、いまの円の位置が頼みになる */
  async ask(label = 'Takes', wish = wishOf(...this.force, this.strange)) {
    if (this.busy) {
      const same = this.asked === label;
      this.stop();
      this.list();
      if (same) {
        this.hooks.say('Stopped');
        this.paint();
        return;
      }
    }
    if (this.takes.length || !this.name) this.home(); // 案を待つ間は、いま作った音のまま聞いていられる
    const ctl = (this.busy = new AbortController());
    const src = this.hooks.base();
    const scene = this.hooks.scene();
    Object.assign(this, { takes: [], near: [], asked: label, where: { ...this.where, scene } });
    this.list();
    this.layout();
    this.breathe();
    this.hooks.say('Claude is listening to the tune. This can take up to a minute');
    let read = 0;
    let chain = Promise.resolve();
    const seen = new Set();
    const take = (text, done) => {
      if (this.busy !== ctl) return;
      const all = readTakes(text, done);
      for (; read < all.length && this.takes.length < TAKES; read++) {
        const t = checkTake(src, all[read], { name: this.name, files: this.hooks.files(), ...this.where });
        if (!t || seen.has(t.key) || t.code === this.hooks.line(t.name) || seen.size >= TAKES) continue;
        seen.add(t.key);
        chain = chain.then(() => this.place(t, ctl)).catch(e => console.warn(e));
      }
    };
    try {
      const { text } = await this.sample(
        prompt({
          src,
          files: this.hooks.imported(),
          name: this.name,
          wish,
          brief: this.brief,
          scene,
          count: TAKES + 1,
          notes: lang === 'ja' ? 'Japanese' : 'English',
        }),
        { cache: false, signal: ctl.signal, onText: ({ text }) => take(text, false) },
      );
      take(text, true);
      await chain;
      if (this.busy !== ctl) return;
      if (!this.moved)
        this.hooks.say(
          this.takes.length
            ? 'Drag the disc toward a take. Notes swap one by one as it gets closer'
            : 'None of the takes would play in this tune. Try again',
        );
    } catch (e) {
      if (this.busy !== ctl || e?.code === 'cancelled') return;
      const lost = [
        'not_granted',
        'sampling_disabled',
        'not_declared',
        'capability_disabled',
        'capability_removed',
      ].includes(e?.code);
      this.hooks.say(
        lost
          ? 'Claude is not available on this page'
          : e?.code === 'rate_limited'
            ? 'Claude is busy or your usage limit is reached. Try again later'
            : e?.code === 'session_expired'
              ? 'Sign in to Claude again, then retry'
              : 'Claude could not finish. Try again',
      );
      if (lost) {
        this.busy = null;
        this.hooks.lost();
        return;
      }
    } finally {
      if (this.busy === ctl) {
        this.busy = null;
        this.list();
        this.paint();
      }
    }
  }

  /** 届いた案を測って置く。先に置いた案は動かさない */
  async place(t, ctl) {
    const heard = await listen(t.program, t.name);
    if (this.name) this.own ??= await listen(this.hooks.draw().program, this.name);
    if (this.busy !== ctl) return;
    if (!this.takes.length && this.moved && !this.hold) {
      this.glide([0, 0], 500);
      await new Promise(r => setTimeout(r, 560));
      if (this.busy !== ctl) return;
    }
    const src = this.hooks.base();
    t = checkTake(src, t, { name: this.name, files: this.hooks.files(), ...this.where }); // 待つ間に曲が変わっていれば、いまの曲で確かめ直す
    if (!t) return;
    this.takes.push({ ...t, heard, up: 0 });
    this.near.push(0);
    this.layout();
    this.rise();
  }
  /** 新しい磁石が、ゆっくり効き始める */
  rise() {
    const f = () => {
      let more = false;
      for (const t of this.takes)
        if (t.up < 1) {
          t.up = calm.matches ? 1 : Math.min(1, t.up + 0.045);
          more = true;
        }
      this.paint();
      if (more) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  }
  /** 待っている間は、頼んだ方向への引きがゆっくり強弱する */
  breathe() {
    const t0 = performance.now();
    const f = now => {
      if (!this.busy) {
        this.wait = 0;
        this.paint();
        return;
      }
      this.wait = calm.matches ? 1 : 1 + 0.45 * Math.sin((now - t0) / 700);
      if (this.shown) this.paint();
      setTimeout(() => requestAnimationFrame(f), 30);
    };
    requestAnimationFrame(f);
  }

  /* ---------- 置き場所 ---------- */

  measure() {
    const w = this.stage.clientWidth;
    const h = this.stage.clientHeight;
    const small = w < 700;
    Object.assign(this, {
      w,
      h,
      small,
      R: small ? 58 : Math.max(62, Math.min(104, h * 0.2)),
      r: small ? 29 : Math.max(36, Math.min(58, h * 0.105)),
    });
    this.layout();
  }
  /** 中心から angle の向きへ、枠に届くまでの距離 */
  room(angle) {
    const mx = this.w / 2 - (this.small ? 62 : this.w < 1100 ? 250 : 310);
    const my = this.h / 2 - this.r - (this.small ? 94 : 52);
    const c = Math.abs(Math.cos(angle));
    const s = Math.abs(Math.sin(angle));
    return Math.min(c > 1e-3 ? mx / c : Infinity, s > 1e-3 ? my / s : Infinity);
  }
  /** (x, y) に置いた案が、説明も含めて占める範囲 [左, 上, 右, 下] */
  area(x, y, note) {
    const r = this.r + 8;
    const long = [...note].reduce((n, c) => n + (c > '\u2fff' ? 15.5 : 8), 8);
    if (this.small) {
      const t = 14 + Math.ceil(long / 124) * 17;
      return [x - 66, y - (y < 0 ? r + t : r), x + 66, y + (y < 0 ? r : r + t)];
    }
    const t = r + Math.min(194, long);
    return [x - (x < 0 ? t : r), y - r, x + (x < 0 ? r : t), y + r];
  }
  layout() {
    if (!this.w) {
      this.told();
      return;
    }
    const base = this.hooks.draw().program ?? EMPTY;
    const was = this.name ? shape(base, this.name, 0) : [];
    const done = [];
    const hw = this.w / 2;
    const hh = this.h / 2;
    const half = this.small ? 48 : 70;
    const keep = [
      [-half, -hh, half, -hh + 46],
      [-half, hh - 46, half, hh],
      [-hw, -60, -hw + 46, 60],
      [hw - 46, -60, hw, 60],
    ];
    for (const t of this.takes) {
      const now = shape(t.program, t.name, 0);
      const far = compare(was, now).ratio;
      const o = this.own;
      if (t.want === undefined || this.own !== t.from) {
        const x = o?.bright && t.heard?.bright ? Math.log2(t.heard.bright / o.bright) / 1.1 : 0;
        const y = o?.count && t.heard?.count ? -Math.log2(t.heard.count / o.count) : 0;
        t.want = Math.hypot(x, y) > 0.08 ? Math.atan2(y, x) : -0.6 + (this.takes.indexOf(t) * Math.PI) / 2;
        t.from = this.own;
      }
      // 測った向きを中心に、四辺の言葉や先に置いた案と重ならない所を探す
      let best = Infinity;
      for (let i = 0; i < 64; i++) {
        const a = t.want + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.1;
        const lo = this.R + this.r + 26;
        const hi = Math.max(lo, this.room(a));
        for (const k of [this.name ? Math.min(1, 0.25 + far * 0.75) : 0.8, 0.6, 1]) {
          const d = lo + (hi - lo) * k;
          const x = Math.cos(a) * d;
          const y = Math.sin(a) * d;
          const box = this.area(x, y, t.note);
          const hit = [...keep, ...done].reduce(
            (n, b) =>
              n +
              Math.max(0, Math.min(box[2], b[2]) - Math.max(box[0], b[0])) *
                Math.max(0, Math.min(box[3], b[3]) - Math.max(box[1], b[1])),
            0,
          );
          const cost = (hit > 0) * 10 + hit / 500 + Math.ceil(i / 2) * 0.1 + (k === 1 || k === 0.6) * 0.3;
          if (cost < best) {
            best = cost;
            Object.assign(t, { x, y, box });
          }
        }
      }
      done.push(t.box);
    }
    this.labels.replaceChildren(
      ...this.takes.map((t, i) => {
        const b = el('button', 'tag');
        const left = !this.small && t.x < 0;
        b.append(t.note || '…');
        b.onclick = () => this.glide([t.x, t.y]);
        b.setAttribute('aria-label', t.note);
        b.dataset.i = i;
        // 狭い画面では、中央から見て外側の上か下に置く。引き寄せた円に隠れない
        const half = 70;
        const x = Math.max(half, Math.min(this.w - half, this.w / 2 + t.x));
        const up = t.y < 0;
        Object.assign(
          b.style,
          this.small
            ? {
                left: `${x}px`,
                [up ? 'bottom' : 'top']: `${this.h / 2 + (up ? -t.y : t.y) + this.r + 6}px`,
                transform: 'translateX(-50%)',
                textAlign: 'center',
              }
            : {
                [left ? 'right' : 'left']:
                  `${left ? this.w / 2 - t.x + this.r + 10 : this.w / 2 + t.x + this.r + 10}px`,
                top: `${this.h / 2 + t.y}px`,
                transform: 'translateY(-50%)',
                textAlign: left ? 'right' : 'left',
              },
        );
        return b;
      }),
    );
    for (const b of this.labels.children) b.style.translate = 'none';
    const at = this.stage.getBoundingClientRect();
    this.spots = [...this.labels.children, ...this.compass]
      .filter(b => b.offsetParent)
      .map(b => {
        const r = b.getBoundingClientRect();
        return [r.left - at.left + r.width / 2, r.top - at.top + r.height / 2, r.width / 2, r.height / 2];
      });
    this.near = this.takes.map((_, i) => this.near[i] ?? 0);
    this.told();
    this.paint();
  }

  /** 円が案に重なる分だけ、案の説明を外へ逃がす */
  dodge() {
    this.boxes = this.spots?.map((s, i) => {
      const t = this.takes[i];
      const b = this.labels.children[i];
      if (!t || !b) return s;
      const push = Math.min(
        this.R - this.r,
        Math.max(0, this.R + this.r - Math.hypot(this.p[0] - t.x, this.p[1] - t.y)),
      );
      const [x, y] = this.small ? [0, Math.sign(t.y) * push] : [(t.x < 0 ? -1 : 1) * push, 0];
      b.style.translate = `${x}px ${y}px`;
      return [s[0] + x, s[1] + y, s[2], s[3]];
    });
  }

  /* ---------- 引き寄せる ---------- */

  grab() {
    const { me } = this;
    me.onpointerdown = e => {
      me.setPointerCapture(e.pointerId);
      cancelAnimationFrame(this.run);
      this.hold = [e.clientX - this.p[0], e.clientY - this.p[1]];
    };
    me.onpointermove = e => {
      if (this.hold) this.to(e.clientX - this.hold[0], e.clientY - this.hold[1]);
    };
    me.onpointerup = me.onpointercancel = () => {
      if (this.hold) this.release();
      this.hold = null;
    };
    this.box.addEventListener('keydown', e => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (d && e.target === me) {
        e.preventDefault();
        this.to(this.p[0] + d[0] * 14, this.p[1] + d[1] * 14);
      }
      if (e.key === 'Enter' && e.target === me) {
        e.preventDefault();
        if (this.name && !this.busy) this.ask();
      }
      if (e.target === this.odd) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (this.moved) this.glide([0, 0]);
        else this.hooks.leave();
      }
    });
    this.stage.addEventListener('click', e => {
      const r = this.stage.getBoundingClientRect();
      const x = e.clientX - r.left - this.w / 2;
      const y = e.clientY - r.top - this.h / 2;
      const t = this.takes.find(t => Math.hypot(t.x - x, t.y - y) < this.r * 1.2);
      if (t && !e.target.closest('.tag, .side')) this.glide([t.x, t.y]);
    });
  }
  /** 円を動かせる幅と高さの半分。ここまで引くと、明るさや音の数が最大になる */
  get span() {
    return [Math.max(40, this.w / 2 - this.R - (this.small ? 18 : 50)), Math.max(40, this.h / 2 - this.R - 34)];
  }
  /** 円を離した。その場の音のまま残る。新しいパートには、まだ動かす音がない */
  release() {
    if (this.moved) this.hooks.wake();
    else if (!this.takes.length) this.glide([0, 0], 260);
  }
  /** 端の言葉を押した。もう一方の軸はそのままで、その方向へ少しずつ進む */
  nudge(side) {
    const [dx, dy] = SIDES[side];
    const [rx, ry] = this.span;
    const step = (v, room, d) => (d ? Math.max(-room, Math.min(room, v + (d * room) / 3)) : v);
    this.glide([step(this.p[0], rx, dx), step(this.p[1], ry, dy)], 300);
  }
  to(x, y) {
    this.stir = performance.now();
    const mx = this.w / 2 - 40;
    const my = this.h / 2 - 40;
    this.p = [Math.max(-mx, Math.min(mx, x)), Math.max(-my, Math.min(my, y))];
    const snap = this.r * 0.55;
    const gap = t => Math.hypot(this.p[0] - t.x, this.p[1] - t.y);
    const hit = this.takes.findIndex(t => gap(t) < snap);
    const here = Math.hypot(...this.p) < snap * 0.7;
    const near = this.takes.map((t, i) =>
      here
        ? 0
        : hit >= 0
          ? +(i === hit)
          : Math.round(Math.max(0, Math.min(0.99, 1 - (gap(t) - snap) / (Math.hypot(t.x, t.y) - snap))) * 100) / 100,
    );
    // 円の位置そのものが音を変える。案に近づくほど、案の音に場所をゆずる
    const left = 1 - Math.max(0, ...near);
    const pull = (v, room) => {
      const a = Math.max(-1, Math.min(1, v / room)) * left;
      return here || !this.name || this.brief || Math.abs(a) < 0.04 ? 0 : Math.round(a * 100) / 100;
    };
    const [rx, ry] = this.span;
    const force = [pull(this.p[0], rx), pull(-this.p[1], ry)];
    const same = near.every((n, i) => n === this.near[i]) && force.every((n, i) => n === this.force[i]);
    this.near = near;
    this.force = force;
    if (!same) {
      this.told();
      this.hooks.hear(
        this.moved ? this.text : null,
        this.takes[near.indexOf(Math.max(...near))]?.name ?? this.name,
        this.where,
      );
    }
    this.paint();
  }
  /** 案や中央へ滑らせる。途中の混ざり方も聞こえるように、ゆっくり */
  glide([x, y], time = 900) {
    cancelAnimationFrame(this.run);
    if (x || y) this.hooks.wake();
    const [a, b] = this.p;
    const t0 = performance.now();
    const ms = calm.matches ? 1 : time;
    const f = now => {
      const k = Math.min(1, Math.max(0, (now - t0) / ms));
      const e = k * k * (3 - 2 * k);
      this.to(a + (x - a) * e, b + (y - b) * e);
      if (k < 1) this.run = requestAnimationFrame(f);
    };
    this.run = requestAnimationFrame(f);
  }
  /** いまの寄せ方を、曲の文字にしたもの */
  get text() {
    return lean(this.name && this.hooks.line(this.name), this.takes, this.near, this.hooks.draw().program, this.force);
  }

  keep() {
    if (!this.moved) return;
    const code = this.text;
    const top = this.near.indexOf(Math.max(...this.near));
    const t = this.takes[top];
    const old = this.name && {
      name: this.name,
      code: this.hooks.line(this.name),
      note: lang === 'ja' ? '前の形' : 'Before',
      old: true,
      up: 1,
    };
    this.keeping = true;
    this.hooks.keep({ name: this.name ?? t.name, code }, this.where);
    this.keeping = false;
    if (this.shown) this.me.focus({ preventScroll: true, focusVisible: false });
    if (!this.name) {
      Object.assign(this, { name: t.name, takes: [], asked: null, brief: '' });
      this.home(true);
      this.rebase();
      return;
    }
    // 前の形も磁石として残すので、いつでも引き返せる
    const near = new Map(this.takes.map((x, i) => [x, this.near[i]]));
    const most = this.w > 1100 && this.h > 500 ? 4 : 3; // 狭い画面では、遠かった案から外す
    const far = [...near]
      .filter(([x, n]) => !x.old && n < 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, most)
      .map(([x]) => x);
    const rest = this.takes.filter(x => far.includes(x));
    this.takes = this.takes.length ? [...rest, old] : [];
    this.line = null;
    this.home(true);
    this.rebase();
  }
  async remeasure() {
    const own = (this.own = await listen(this.hooks.draw().program, this.name));
    const list = this.takes;
    for (const t of list) t.heard ??= await listen(t.program, t.name);
    if (this.takes === list && this.own === own) this.layout();
  }

  /* ---------- 表示 ---------- */

  list() {
    const names = this.hooks.names();
    const had = document.activeElement?.closest?.('.rail') && document.activeElement.textContent;
    this.tabs.replaceChildren(
      ...[...names, null].map(n => {
        const b = el('button', n ? '' : 'part');
        if (n) b.textContent = n;
        else {
          b.innerHTML = ICONS.spark;
          b.append('Part');
          b.title = 'A new part from Claude';
        }
        b.setAttribute('aria-pressed', n === this.name);
        b.onclick = () => this.show({ name: n });
        return b;
      }),
    );
    const wishes = this.brief ? [['Again', '']] : this.name ? [] : PARTS;
    this.chips.replaceChildren(
      ...wishes.map(([label, wish]) => {
        const b = el('button', '', label);
        b.setAttribute('aria-pressed', this.asked === label && !!this.busy);
        b.onclick = () => this.ask(label, wish);
        return b;
      }),
    );
    for (const b of this.compass) {
      b.hidden = !this.name || !!this.brief;
    }
    this.seek.hidden = !this.name || !!this.brief;
    this.seek.innerHTML = this.busy ? ICONS.close : ICONS.spark;
    this.seek.append(this.busy ? 'Stop' : 'Takes');
    this.seek.title = this.busy ? 'Stop asking' : 'Ask Claude for four takes in the direction of the disc (Enter)';
    this.seek.setAttribute('aria-pressed', !!this.busy);
    if (had)
      [...this.tabs.children, ...this.chips.children].find(b => b.textContent === had)?.focus({ preventScroll: true });
    this.tabs.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /** 下の帯と、中央の数字 */
  told() {
    const on = this.moved;
    const line = this.name ? this.hooks.line(this.name) : '';
    const text = on ? this.text : (line ?? '');
    const top = Math.max(0, ...this.near);
    const i = this.near.indexOf(top);
    const t = this.takes[i];
    this.bar.classList.toggle('on', on);
    this.ok.disabled = this.drop.disabled = !on;
    let at = on ? 0 : text.length;
    if (on && line) while (at < line.length && line[at] === text[at]) at++; // 変わった所から先を青くする
    const mark = el('mark', '', text.slice(at));
    this.code.replaceChildren(text.slice(0, at), ...(at < text.length ? [mark] : []));
    if (at && at < text.length) this.code.scrollTop = this.code.scrollHeight;
    else this.code.scrollTop = 0;
    const pulled = top >= 0.03;
    this.pct.textContent = pulled ? Math.round(top * 100) : '';
    this.me.setAttribute('aria-label', pulled ? `${Math.round(top * 100)}%` : 'Current sound');
    for (const b of this.labels.children) b.classList.toggle('near', this.near[b.dataset.i] >= 0.5);
    const [x, y] = this.force;
    const sides = { left: -x, right: x, up: y, down: -y };
    for (const b of this.compass) {
      const v = Math.round(Math.max(0, sides[b.classList[1]]) * 100);
      if (v) b.dataset.n = v;
      else delete b.dataset.n;
    }
    if (!on) return;
    const pg = this.hooks.draw().program;
    const d = compare(this.name ? shape(pg, this.name, 0) : [], this.heard(0));
    const quiet = this.hooks.silent(this.name);
    this.hooks.say(
      quiet !== null
        ? `${this.name} is silent in ${quiet ? `the scene "${quiet}"` : 'this mix'}, so you will not hear it here`
        : !pulled
          ? join([
              x && `${WORDS[x > 0 ? 'right' : 'left']} ${Math.round(Math.abs(x) * 100)}%`,
              y && `${WORDS[y > 0 ? 'up' : 'down']} ${Math.round(Math.abs(y) * 100)}%`,
            ])
          : this.small
            ? `${Math.round(top * 100)}%. ${d.came} in, ${d.left} out`
            : `${t.note || 'Take'}: ${Math.round(top * 100)}%. ${d.came} in, ${d.left} out`,
    );
  }
  /** いまの寄せ方で鳴る音。鳴っている曲が追いつく前でも、同じ結果になるように文から作る */
  heard(bar) {
    const pg = this.hooks.draw().program ?? EMPTY;
    if (!this.moved) return this.name ? shape(pg, this.name, bar) : [];
    const text = this.text;
    const name = this.name ?? this.takes[this.near.indexOf(Math.max(...this.near))].name;
    if (this.memo?.text !== text) {
      const src = this.hooks.base();
      this.memo = {
        text,
        program: analyze(splice(src, placeTake(src, { name, code: text }, this.where)), null, this.hooks.files())
          .program,
      };
    }
    return shape(this.memo.program, name, bar);
  }

  colors() {
    const css = getComputedStyle(document.documentElement);
    const v = k => css.getPropertyValue(`--${k}`).trim();
    return (this.c ??= { ink: v('ink'), soft: v('soft'), mine: v('mine'), on: v('on-ink'), spark: v('spark') });
  }
  paint() {
    this.still = false;
  }
  /** 画面の書き直し。砂鉄は動いたときだけ、針は鳴っている間だけ */
  frame() {
    if (!this.shown || !this.w || !this.front.offsetParent) return;
    const { program, pos, live } = this.hooks.draw();
    const bar = Math.floor(pos / TURN) * TURN;
    if (this.still && !live && this.last === bar) return;
    const c = this.colors();
    const { g, w, h, R, r } = this;
    const d = Math.min(2, devicePixelRatio || 1);
    const X = w / 2;
    const Y = h / 2;
    const [px, py] = this.p;
    if (!this.still) {
      this.dodge();
      const poles = this.takes.map((t, i) => [X + t.x, Y + t.y, (0.75 + this.near[i] * 1.1) * t.up, this.near[i], r]);
      // 案がまだなければ、四辺が弱い磁石になる。引いた分だけ強く、青くなる。待っている間は、頼んだ方向がゆっくり脈を打つ
      const [fx, fy] = this.force;
      const still = !fx && !fy;
      if (this.name && !poles.length && !this.brief)
        for (const [k, [x, y]] of Object.entries(SIDES)) {
          const n = Math.max(0, x * fx - y * fy);
          const beat = this.busy ? this.wait * (still ? 0.42 : n ? 1 : 0) : 0;
          poles.push([
            X + x * (w / 2 + 8),
            Y + y * (h / 2 + 8),
            0.55 + n * 1.1,
            Math.min(1, Math.max(n * 0.95, beat * (still ? 1 : 0.35 + n * 0.5))),
            0,
          ]);
        }
      this.sand.draw({
        me: [X + px, Y + py, R],
        poles,
        boxes: this.boxes ?? [],
        ink: c.ink,
        hot: c.mine,
        twist: this.strange ** 1.5 * 1.15,
      });
      Object.assign(this.me.style, {
        left: `${X + px - R}px`,
        top: `${Y + py - R}px`,
        width: `${R * 2}px`,
        height: `${R * 2}px`,
        fontSize: `${R * (this.near.includes(1) ? 0.27 : 0.33)}px`,
      });
    }
    this.still = true;
    this.last = bar;
    if (this.front.width !== Math.round(w * d) || this.front.height !== Math.round(h * d)) {
      this.front.width = Math.round(w * d);
      this.front.height = Math.round(h * d);
    }
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    const base = this.name ? shape(program ?? EMPTY, this.name, bar) : [];
    const lists = this.takes.map(t => shape(t.program, t.name, bar));
    const now = this.heard(bar);
    const head = live ? pos : null;
    this.takes.forEach((t, i) => {
      const color = this.near[i] >= 0.5 ? c.mine : c.ink;
      dial(g, X + t.x, Y + t.y, r, lists[i], {
        ink: color,
        mark: color,
        faint: c.soft,
        span: range([lists[i]]),
        up: t.up,
      });
    });
    // いまの音だけは、鉄の塊。画面で一つだけの重い物にして、つかむ所だと分かるようにする
    g.fillStyle = c.ink;
    g.beginPath();
    g.arc(X + px, Y + py, R, 0, Math.PI * 2);
    g.fill();
    const diff = compare(base, now);
    const open = Math.min(1, Math.max(0, ...this.near) / 0.12); // 案に近づくと中央が開いて、数字が入る
    const top = this.near.indexOf(Math.max(...this.near));
    const span = range([base, now, ...(open ? [lists[top]] : [])]); // 近い案の高さも含めておき、引いている途中で位置が動かないようにする
    dial(g, X + px, Y + py, R, now, {
      ink: c.on,
      mark: c.spark,
      faint: c.on,
      span,
      hole: 0.14 + 0.24 * open * open * (3 - 2 * open),
      fresh: this.moved ? diff.fresh : null,
      gone: this.moved ? diff.gone : [],
      head,
    });
  }
}
