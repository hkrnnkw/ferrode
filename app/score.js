// 譜面。パターンは時間の関数なので、まだ鳴っていない未来の音もそのまま描ける。

import { F } from '../src/core/fraction.js';
import { tr } from './say.js';
import { ICONS } from './icons.js';

// 流れる譜面は目が疲れるので、小節の升は動かさない。動くのは再生位置の線だけ。
// 鳴り終えた小節の升には、その先の小節を入れる。

const RULER = 34; // 小節番号と場面の名前を書く帯の高さ
const OUT = 64; // いちばん下の、出力の波形を残す帯の高さ
const STRIP = 84; // 切り分けるために開いた帯の高さ
const FONT = "Archivo, 'Noto Sans JP', sans-serif";

export class Score {
  constructor(canvas, list, onToggle) {
    Object.assign(this, { canvas, list, onToggle, cache: new Map(), lane: 34, open: -1 });
    this.g = canvas.getContext('2d');
    list.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) onToggle(b.closest('li').dataset.name, b.className, b.value);
    });
    this.ink();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.ink());
    new MutationObserver(() => this.ink()).observe(document.documentElement, { attributeFilter: ['data-theme'] });
    new ResizeObserver(() => this.fit()).observe(canvas.parentElement);
  }

  /** 色は style.css に合わせる */
  ink() {
    const css = getComputedStyle(document.documentElement);
    this.c = Object.fromEntries(
      ['lit', 'plate', 'field', 'band', 'ink', 'on-ink', 'on-hot', 'soft', 'line', 'hair', 'hot', 'trail'].map(k => [
        k,
        css.getPropertyValue(`--${k}`).trim(),
      ]),
    );
  }

  clear() {
    this.trace = null;
  }

  /** 再生位置が前回から進んだ分だけ、波形を書き足す。描いた所は、次に同じ升へ来るまで動かない */
  record(now, sound, slots, cols) {
    const size = slots * cols;
    const bar = Math.floor(now);
    const end = Math.floor((now - bar) * cols);
    if (this.trace?.cols !== cols || this.trace.lo.length !== size)
      this.trace = { cols, lo: new Float32Array(size), hi: new Float32Array(size).fill(NaN), bar, next: end };
    const t = this.trace;
    // past は、その小節の頭から今までに過ぎた小節数
    const fill = (to, past) => {
      for (let k = t.next, at = (t.bar % slots) * cols; k < to; k++) {
        const r = sound(past - k / cols, past - (k + 1) / cols);
        t.lo[at + k] = r ? r[0] : 0;
        t.hi[at + k] = r ? r[1] : NaN;
      }
    };
    if (t.bar !== bar || end < t.next - cols / 2) {
      fill(cols, now - bar + 1);
      t.bar = bar;
      t.next = 0;
    } // 繰り返しで頭に戻ったときも、前の小節を最後まで書いてから移る
    fill(end, now - bar);
    t.next = Math.max(t.next, end);
  }

  /** from 列から to 列までの波形を塗る */
  wave(from, to, left, step, mid, color) {
    const { g, trace: t } = this;
    const amp = OUT / 2 - 4;
    const y = v => mid - Math.sign(v) * Math.min(1, Math.abs(v)) ** 0.75 * amp; // 小さい音も見えるように少し持ち上げる
    g.fillStyle = color;
    for (let i = from; i < to; i++)
      if (!Number.isNaN(t.hi[i])) {
        const top = y(t.hi[i]);
        g.fillRect(left + (i - from) * step, top, step, Math.max(1, y(t.lo[i]) - top));
      }
  }

  /** トラック i の上端 */
  top(i) {
    return RULER + i * this.lane + (this.open >= 0 && i > this.open ? STRIP : 0);
  }

  fit() {
    const w = this.canvas.parentElement.clientWidth - this.list.offsetWidth;
    const h = this.top(Math.max(1, this.count)) + OUT;
    const d = devicePixelRatio || 1;
    if (this.w === w && this.h === h && this.d === d) return;
    Object.assign(this, { w, h, d });
    this.canvas.width = w * d;
    this.canvas.height = h * d;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  }

  /** chop は開いている帯の様子 { name, grids, grid, edited, box }。was は、試聴している間の、元の曲とトラック { program, name } */
  setProgram(program, chop, quiet = false, was = null) {
    this.was = was;
    const tracks = [...program.tracks.values()];
    this.count = tracks.length;
    this.lane = tracks.length > 7 ? 30 : 38;
    this.open = tracks.findIndex(t => t.name === chop.name);
    this.list.parentElement.style.setProperty('--lane', `${this.lane}px`);
    this.list.parentElement.style.setProperty('--strip', `${STRIP}px`);
    this.list.style.paddingTop = `${RULER}px`;
    this.list.replaceChildren(
      ...tracks.map(t => {
        const li = document.createElement('li');
        const name = document.createElement('button');
        const solo = document.createElement('button');
        li.dataset.name = t.name;
        li.className = [t.mute && 'off', t.solo && 'solo', t.stale && 'stale', t.bus && 'bus']
          .filter(Boolean)
          .join(' ');
        name.className = 'mute';
        name.textContent = t.name;
        name.title = t.mute ? 'Unmute' : 'Mute';
        name.setAttribute('aria-pressed', t.mute);
        solo.className = 'solo';
        solo.innerHTML = ICONS.solo;
        solo.title = 'Solo';
        solo.setAttribute('aria-label', `Solo ${t.name}`);
        solo.setAttribute('aria-pressed', t.solo);
        li.append(name);
        if (t.bus) return li; // バスは音を鳴らさないので、独奏も切り分けもできない
        const cut = document.createElement('button');
        const on = t.name === chop.name;
        cut.className = 'chop';
        cut.title = 'Chop';
        cut.setAttribute('aria-label', `Chop ${t.name}`);
        cut.setAttribute('aria-expanded', on);
        cut.innerHTML = ICONS.chop;
        const ask = document.createElement('button');
        ask.className = 'spark';
        ask.innerHTML = ICONS.spark;
        ask.title = 'Takes from Claude';
        ask.setAttribute('aria-label', `Takes of ${t.name}`);
        li.append(solo, cut, ask);
        if (on) {
          const tools = document.createElement('div');
          tools.className = 'tools';
          for (const n of chop.grids) {
            const b = document.createElement('button');
            b.className = 'grid';
            b.value = n;
            b.textContent = n;
            b.title = `Cut the bar into ${n}`;
            b.setAttribute('aria-pressed', n === chop.grid);
            tools.append(b);
          }
          const clear = document.createElement('button');
          clear.className = 'clear';
          clear.innerHTML = ICONS.reset;
          clear.title = 'Put every slice back';
          clear.setAttribute('aria-label', 'Reset the slices');
          clear.disabled = !chop.edited;
          tools.append(clear);
          li.append(tools);
          li.classList.add('open');
        }
        return li;
      }),
    );
    const out = document.createElement('li');
    out.className = 'out';
    out.style.height = `${OUT}px`;
    const all = document.createElement('button');
    all.className = 'hush';
    all.innerHTML = quiet ? ICONS.silent : ICONS.output;
    all.title = quiet ? 'Turn the sound back on' : 'Turn all sound off';
    all.setAttribute('aria-label', 'Mute all');
    all.setAttribute('aria-pressed', quiet);
    const part = document.createElement('button');
    part.className = 'spark';
    part.innerHTML = ICONS.spark;
    part.append('Part');
    part.title = 'A new part from Claude';
    out.append(part, all);
    this.list.append(out);
    // バスは音を鳴らさないので、譜面の代わりにどこから受け取っているかを示す
    this.buses = tracks
      .map((t, i) => [i, t])
      .filter(([, t]) => t.bus)
      .map(([i, t]) => {
        const from = tracks
          .filter(s => s.route.to?.to === t.name || s.route.sends.some(x => x.to === t.name))
          .map(s => s.name);
        return [
          i,
          from.length ? `← ${from.join('  ')}` : tr('nothing is sent here'),
          t.route.fx.map(f => f.def.name).join(' → '),
        ];
      });
    this.index = new Map(tracks.map((t, i) => [t.name, i]));
    chop.box.style.top = `${this.top(this.open) + this.lane}px`;
    this.fit();
  }

  bar(program, c) {
    let m = this.cache.get(program);
    if (!m) {
      m = new Map();
      this.cache.set(program, m);
      if (this.cache.size > 4) this.cache.delete(this.cache.keys().next().value);
    }
    if (!m.has(c)) {
      if (m.size > 24) m.delete(m.keys().next().value);
      const evs = c < 0 ? [] : program.events(F(c), F(c + 1), { all: true, curves: false });
      m.set(
        c,
        evs.map(e => ({
          t: e.cycle.valueOf(),
          d: e.dur,
          midi: e.midi,
          track: e.track,
          on: e.on,
          vel: e.vel,
          drum: e.synth.name,
        })),
      );
    }
    return m.get(c);
  }

  /** 横位置(画面の座標)にある小節 */
  barAt(x) {
    const r = this.canvas.getBoundingClientRect();
    const n = this.shown?.length ?? 1;
    return this.shown?.[Math.max(0, Math.min(n - 1, Math.floor(((x - r.left) / r.width) * n)))] ?? 0;
  }

  /** programAt(小節) がその小節で鳴る Program を返す。sound は鳴っている音の波形を答える関数(止まっていれば null)。
      loop は繰り返している小節 [始め, 終わり)、mark は譜面に示す範囲 */
  draw(now, sound, programAt, loop = null, mark = loop) {
    const { g, w, h, d, lane, c: ink } = this;
    if (!w || w < 0) return;
    const slots = w >= 760 ? 4 : w >= 480 ? 3 : 2;
    const px = w / slots;
    const bar = Math.floor(now);
    const foot = h - OUT;
    if (this.slots !== slots) {
      this.slots = slots;
      this.clear();
    }
    const cols = Math.round(px * d);
    if (sound) this.record(now, sound, slots, cols);
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    g.textBaseline = 'middle';
    // 小節の升は、繰り返しても動かさない。繰り返しの先に出る升には、次の回に鳴る小節を入れる
    const ahead = (c, s) => c + ((s - (c % slots) + slots) % slots);
    const slotOf = (this.shown = Array.from({ length: slots }, (_, s) => {
      const c = ahead(bar, s);
      return loop && c >= loop[1] ? ahead(loop[0], s) : c;
    }));

    // 案へ寄せている間は、新しく入る音を青に、抜けた音を輪郭だけにする
    const id = e => `${(e.t % 1).toFixed(4)}/${e.midi}`;
    const changed = new Set();
    // 高さの範囲は、見えている小節の全体でそろえる
    const span = new Map();
    const bars = new Map();
    for (const c of slotOf) {
      const evs = (loop?.[0] === c ? [c] : [c - 1, c])
        .flatMap(k => this.bar(programAt(Math.max(0, k)), k))
        .filter(e => this.index?.has(e.track) && e.t + e.d > c);
      if (this.was) {
        const old = this.bar(this.was.program, c).filter(e => e.track === this.was.name);
        const had = new Map(old.map(e => [id(e), e]));
        const mine = evs.filter(e => e.track === this.was.name && e.t >= c);
        const has = new Set(mine.map(id));
        for (const e of mine) if (had.get(id(e))?.drum !== e.drum) changed.add(e);
        for (const e of old)
          if (!has.has(id(e))) {
            evs.push({ ...e, gone: true });
          }
      }
      bars.set(c, evs);
      for (const e of evs) {
        const s = span.get(e.track) ?? [Infinity, -Infinity];
        span.set(e.track, [Math.min(s[0], e.midi), Math.max(s[1], e.midi)]);
      }
    }

    slotOf.forEach((c, s) => {
      const pg = programAt(c);
      const left = Math.round(s * px);
      const here = c === bar;
      const held = mark && mark[0] <= c && c < mark[1];
      const dim = mark && !held ? 0.3 : 1;
      g.save();
      g.beginPath();
      g.rect(left, 0, px + 1, h);
      g.clip();
      if (here && ink.lit) {
        g.fillStyle = ink.lit;
        g.fillRect(left, 0, px + 1, h);
      } // いまの小節は、ガラスの奥から光を入れる
      if (here || held) {
        g.fillStyle = here ? ink.ink : ink.hot;
        g.fillRect(left, 0, px + 1, RULER);
      }
      if (here && held) {
        g.fillStyle = ink.hot;
        g.fillRect(left, RULER - 8, px + 1, 8);
      }
      g.fillStyle = here ? ink['on-ink'] : held ? ink['on-hot'] : ink.ink;
      g.font = "900 19px Archivo, 'Arial Black', sans-serif";
      g.fontStretch = 'expanded';
      g.fillText(c + 1, left + 12, RULER / 2 + (here && held ? -3 : 1));
      const scene = pg.sceneAt(F(c));
      const n = g.measureText(c + 1).width;
      g.fontStretch = 'normal';
      if (scene) {
        g.font = `600 15px ${FONT}`;
        g.fillText(scene, left + n + 24, RULER / 2 + (here && held ? -2 : 2));
      }
      g.fillStyle = ink.hair;
      for (let b = 1; b < pg.beats; b++) g.fillRect(Math.round(left + (b * px) / pg.beats), RULER, 1, h);
      for (let i = 0; i <= this.count; i++) g.fillRect(left, this.top(i), px + 1, 1);
      for (const e of bars.get(c))
        this.note(
          e,
          now,
          c < bar ? null : sound,
          span.get(e.track),
          left,
          px,
          c,
          this.top(this.index.get(e.track)),
          lane,
          dim,
          changed.has(e),
        );
      g.globalAlpha = dim;
      const mid = Math.round(foot + OUT / 2) + 0.5;
      const step = px / cols;
      g.fillStyle = ink.hair;
      g.fillRect(left, mid - 0.5, px + 1, 1);
      if (this.trace?.cols === cols) {
        const from = s * cols;
        const to = here && sound ? from + Math.floor((now - bar) * cols) : from;
        this.wave(from, to, left, step, mid, ink.hot); // いまの小節で鳴った所
        this.wave(to, from + cols, left + (to - from) * step, step, mid, ink.soft);
      }
      g.restore();
    });

    g.fillStyle = ink.line;
    for (let s = 1; s < slots; s++) g.fillRect(Math.round(s * px) - 1, 0, 3, h);
    g.fillRect(0, RULER - 1, w, 3);
    g.fillRect(0, foot - 1, w, 3);

    g.font = `500 14px ${FONT}`;
    for (const [i, from, fx] of this.buses ?? []) {
      const text = fx ? `${from}   ${fx}` : from;
      const y = this.top(i);
      g.fillStyle = ink.plate || ink.field;
      g.fillRect(6, y + 2, g.measureText(text).width + 12, lane - 3); // 罫線が文字に重ならないように
      g.fillStyle = ink.ink;
      g.fillText(text, 12, y + lane / 2 + 1);
    }

    g.fillStyle = ink.hot;
    g.fillRect(Math.round(((bar % slots) + now - bar) * px * d) / d, RULER, 4, h);
    if (this.open >= 0) this.strip(now, sound, bars.get(bar), span);
  }

  /** 音 1 つ。c 小節目を left から幅 px に描く */
  note(e, now, sound, [lo, hi], left, px, c, top, tall, dim = 1, fresh = false) {
    const { g, c: ink } = this;
    const x = left + 3 + (e.t - c) * px;
    const len = Math.max(5, e.d * px - 4);
    // 高さの動かないトラックは、棒の高さで強さを見せる
    const flat = hi - lo < 0.5;
    const nh = Math.round(
      flat ? tall * Math.min(0.8, 0.26 + e.vel * 0.34) : Math.max(5, Math.min(9, tall / (hi - lo + 2))),
    );
    const y = Math.round(top + (flat ? (tall - nh) / 2 : 5 + (1 - (e.midi - lo) / (hi - lo)) * (tall - 10 - nh)));
    g.globalAlpha = dim * (e.on ? 1 : 0.22);
    if (e.gone) {
      g.strokeStyle = ink.soft;
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, (flat ? Math.min(len, Math.max(8, px / 22)) : len) - 1, nh - 1);
      return;
    }
    g.fillStyle =
      !e.on || !sound || e.t > now
        ? fresh
          ? ink.hot
          : ink.ink
        : now < e.t + Math.max(e.d, 0.06)
          ? ink.hot
          : ink.trail;
    g.fillRect(x, y, flat ? Math.min(len, Math.max(8, px / 22)) : len, nh);
  }

  /** 開いた帯。いまの小節を、譜面の幅いっぱいに引き伸ばして見せる。断片の区切りと番号は、上に重なるボタンの側が描く */
  strip(now, sound, evs, span) {
    const { g, w, c: ink } = this;
    const top = this.top(this.open) + this.lane;
    const bar = Math.floor(now);
    g.fillStyle = ink.field;
    g.fillRect(0, top, w, STRIP);
    g.save();
    g.beginPath();
    g.rect(0, top, w, STRIP);
    g.clip();
    for (const e of evs)
      if (this.index.get(e.track) === this.open)
        this.note(e, now, sound, span.get(e.track), 0, w, bar, top + 24, STRIP - 28);
    g.restore();
    g.globalAlpha = 1;
    g.fillStyle = ink.line;
    g.fillRect(0, top - 1, w, 3);
    g.fillRect(0, top + STRIP - 1, w, 3);
    if (sound) {
      g.fillStyle = ink.hot;
      g.fillRect(Math.round((now - bar) * w), top, 4, STRIP);
    }
  }
}
