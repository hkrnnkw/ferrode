// 音声エンジン。ブラウザの AudioWorklet でも Node でも同じものが動く。
// 受け取るのは「何フレーム目に何を鳴らすか」の列だけで、言語やパターンのことは知らない。

import { BLOCK, SVF, instantiate, seedAt } from './synth.ts';
import { Channel } from './channel.ts';

const MAX_VOICES = 64;
const { min, max, abs, exp, tanh, floor, cos, sin, PI, round, pow } = Math;

/** 数値、または音の長さにわたる値の列を、いまの位置で読む */
const read = (v, x) => {
  if (typeof v === 'number') return v;
  const p = min(1, max(0, x)) * (v.length - 1);
  const i = floor(p);
  return i + 1 < v.length ? v[i] + (v[i + 1] - v[i]) * (p - i) : v[i];
};

class Voice {
  constructor(def, sr) {
    this.def = def;
    this.sr = sr;
    this.inputs = {
      freq: new Float64Array(BLOCK),
      vel: new Float64Array(BLOCK),
      t: new Float64Array(BLOCK),
      bar: new Float64Array(BLOCK),
      beat: new Float64Array(BLOCK),
      pos: new Float64Array(BLOCK),
    };
    for (const p of def.params) this.inputs[p.name] = new Float64Array(BLOCK);
    const g = instantiate(def.body, sr, this, this.inputs);
    this.out = g.out;
    this.outR = g.outR;
    this.nodes = g.nodes;
    this.mix = new Float64Array(BLOCK);
    this.mixR = this.outR && new Float64Array(BLOCK);
    this.strips = (this.outR ? [0, 1] : [0]).map(() => ({ lp: new SVF(sr), hp: new SVF(sr), held: 0, left: 0 }));
  }

  start(ev, from, frame) {
    this.ev = ev;
    this.track = ev.track;
    this.born = frame;
    this.age = 0;
    this.base = 0;
    this.broken = false;
    this.gate = max(1, round(ev.dur * this.sr));
    this.len = this.gate;
    this.endAt = Infinity;
    this.quiet = 0;
    this.from = from ?? ev.freq;
    this.g0 = null;
    const seed = (Math.imul(frame + 1, 0x9e3779b1) ^ round(ev.freq * 100)) | 0 || 1;
    this.nodes.forEach((n, k) => n.reset?.(seedAt(seed, k)));
    for (const s of this.strips) {
      s.lp.reset();
      s.hp.reset();
      s.held = s.left = 0;
    }
  }

  /** a から b までを計算して、トラックの通り道 ch と共通のエコー・残響に足す。鳴り終わったら false */
  render(a, b, bus, ch) {
    const { ev, sr, inputs, def } = this;
    const p = ev.p;
    const n = b - a;
    this.base = this.age - a; // 添字 i のサンプルは、発音から base + i 番目
    const x0 = this.age / this.len;
    const x1 = (this.age + n) / this.len;
    for (const { name, value } of def.params) {
      const buf = inputs[name];
      const v = p[name];
      if (Array.isArray(v)) {
        const s = read(v, x0);
        const d = (read(v, x1) - s) / n;
        for (let i = a; i < b; i++) buf[i] = s + d * (i - a);
      } else buf.fill(v ?? value, a, b);
    }
    const glide = p.glide ? read(p.glide, 0) * sr : 0;
    if (glide > 0 && this.age < glide * 1.5 && this.from !== ev.freq) {
      const r = this.from / ev.freq;
      for (let i = a; i < b; i++) inputs.freq[i] = ev.freq * pow(r, exp((-5 * (this.age + i - a)) / glide));
    } else inputs.freq.fill(ev.freq, a, b);
    inputs.vel.fill(ev.vel, a, b);
    inputs.bar.fill(bus.time.bar, a, b);
    inputs.beat.fill(bus.time.beat, a, b);
    for (let i = a; i < b; i++) {
      inputs.t[i] = (this.age + i - a) / sr;
      inputs.pos[i] = bus.time.pos + i * bus.time.step;
    }

    for (const node of this.nodes) node.run(a, b);

    if (this.age === 0) {
      let end = this.gate;
      for (const node of this.nodes) {
        const t = node.tail?.(b - 1);
        if (t) end = max(end, (t.abs ?? 0) * sr, this.gate + (t.gate ?? 0) * sr);
      }
      this.endAt = min(end, this.gate + 30 * sr);
    }

    this.strip(this.strips[0], this.out, this.mix, a, b, x0, x1);
    if (this.outR) this.strip(this.strips[1], this.outR, this.mixR, a, b, x0, x1);

    const g1 = read(p.gain ?? 1, x1) * ev.vel;
    const g0 = this.g0 ?? read(p.gain ?? 1, x0) * ev.vel;
    const pan = min(1, max(-1, read(p.pan ?? 0, x0)));
    const pl = cos(((pan + 1) * PI) / 4);
    const pr = sin(((pan + 1) * PI) / 4);
    const room = read(p.room ?? 0, x0);
    const echo = read(p.echo ?? 0, x0);
    const duck = bus.ducks.get(this.track)?.buf;
    const fade = 0.005 * sr;
    const x = this.mix;
    const y = this.mixR ?? this.mix;
    let peak = 0;
    for (let i = a; i < b; i++) {
      let g = g0 + ((g1 - g0) * (i - a)) / n;
      const left = this.endAt - (this.age + i - a);
      if (left < fade) g *= max(0, left / fade);
      const L = x[i] * g * pl;
      const R = y[i] * g * pr;
      const m = abs(L) + abs(R);
      if (!(m < 16)) continue; // 発散した音色が全体を壊さないように
      if (m > peak) peak = m;
      ch.L[i] += L;
      ch.R[i] += R;
      if (room || echo) {
        const d = duck ? duck[i] : 1;
        bus.room[i] += (L + R) * 0.7071 * room * d;
        bus.eL[i] += L * echo * d;
        bus.eR[i] += R * echo * d;
      }
    }
    if (this.broken) {
      bus.broken.add(this.track);
      return false;
    }
    this.g0 = g1;
    this.age += n;
    this.quiet = peak < 1e-5 ? this.quiet + n : 0;
    return this.age < this.endAt && !(this.age > this.gate && this.quiet > 2048);
  }

  /** どの音色にも付く drive・crush・lpf・hpf */
  strip(s, src, dst, a, b, x0, x1) {
    const { p } = this.ev;
    const n = b - a;
    const drive = p.drive !== undefined ? read(p.drive, x0) : 0;
    const crush = p.crush !== undefined ? read(p.crush, x0) : 0;
    const lpf = p.lpf !== undefined;
    const hpf = p.hpf !== undefined;
    const res = p.res !== undefined ? read(p.res, x0) : 0;
    const l0 = lpf && read(p.lpf, x0);
    const l1 = lpf && read(p.lpf, x1);
    if (hpf) s.hp.set(read(p.hpf, x0), 0);
    for (let i = a; i < b; i++) {
      let v = src[i];
      if (drive > 0) v = tanh(v * (1 + drive * 4)) / (1 + drive * 0.6);
      if (crush > 0) {
        if (s.left-- <= 0) {
          const q = pow(2, 16 - 13 * min(1, crush));
          s.held = round(v * q) / q;
          s.left = floor(crush * crush * 24);
        }
        v = s.held;
      }
      if (lpf) {
        if (i === a || !(i & 15)) s.lp.set(l0 + ((l1 - l0) * (i - a)) / n, res);
        v = s.lp.tick(v, 0);
      }
      if (hpf) v = s.hp.tick(v, 2);
      dst[i] = v;
    }
  }
}

/** 左右に跳ねるエコー。テンポが変わるとテープのように滑らかに追従する */
class Echo {
  constructor(sr) {
    this.sr = sr;
    this.n = sr * 4;
    this.l = new Float32Array(this.n);
    this.r = new Float32Array(this.n);
    this.w = 0;
    this.time = this.goal = sr * 0.375;
    this.fb = 0.45;
    this.fl = this.fr = 0;
  }
  set(sec, fb) {
    this.goal = min(this.n - 4, max(32, sec * this.sr));
    this.fb = min(0.95, max(0, fb));
  }
  run(inL, inR, L, R, n) {
    for (let i = 0; i < n; i++) {
      this.time += (this.goal - this.time) * 0.0002;
      const p = this.w - this.time + this.n;
      const k = floor(p);
      const f = p - k;
      const a = k % this.n;
      const b = (k + 1) % this.n;
      const l = this.l[a] * (1 - f) + this.l[b] * f;
      const r = this.r[a] * (1 - f) + this.r[b] * f;
      this.fl += (l - this.fl) * 0.45;
      this.fr += (r - this.fr) * 0.45;
      this.l[this.w] = inL[i] + inR[i] * 0.3 + this.fr * this.fb;
      this.r[this.w] = inR[i] * 0.3 + this.fl * this.fb;
      if (++this.w === this.n) this.w = 0;
      L[i] += l;
      R[i] += r;
    }
  }
}

/** 8 本の遅延線を混ぜ合わせる残響(FDN) */
class Reverb {
  constructor(sr) {
    this.lines = [1123, 1327, 1559, 1801, 2089, 2351, 2647, 2927].map(n => new Float32Array(round((n * sr) / 44100)));
    this.pos = new Int32Array(8);
    this.damp = new Float32Array(8);
    this.v = new Float32Array(8);
    this.pre = new Float32Array(round(sr * 0.018));
    this.pp = 0;
    this.fb = 0.86;
    this.ap = [241, 557].map(n => ({ b: new Float32Array(round((n * sr) / 44100)), i: 0 }));
  }
  set(size) {
    this.fb = 0.6 + 0.39 * min(1, max(0, size));
  }
  run(x, L, R, n) {
    const { lines, pos, damp, v } = this;
    for (let i = 0; i < n; i++) {
      let s = this.pre[this.pp];
      this.pre[this.pp] = x[i];
      if (++this.pp === this.pre.length) this.pp = 0;
      for (const a of this.ap) {
        const d = a.b[a.i];
        const y = d - 0.6 * s;
        a.b[a.i] = s + 0.6 * y;
        if (++a.i === a.b.length) a.i = 0;
        s = y;
      }
      let sum = 0;
      for (let k = 0; k < 8; k++) {
        const y = lines[k][pos[k]];
        damp[k] += (y - damp[k]) * 0.55;
        v[k] = damp[k];
        sum += damp[k];
      }
      sum *= 0.25;
      for (let k = 0; k < 8; k++) {
        lines[k][pos[k]] = s * 0.35 + (v[k] - sum) * this.fb + 1e-20;
        if (++pos[k] === lines[k].length) pos[k] = 0;
      }
      L[i] += v[0] - v[2] + v[4] - v[6];
      R[i] += v[1] - v[3] + v[5] - v[7];
    }
  }
}

export class Engine {
  constructor(sr) {
    this.sr = sr;
    this.frame = 0;
    this.defs = new Map();
    this.pool = new Map();
    this.voices = [];
    this.queue = [];
    this.lastFreq = new Map();
    this.ducks = new Map();
    this.echo = new Echo(sr);
    this.reverb = new Reverb(sr);
    this.level = 0.8;
    this.master = 0.8;
    this.env = 0;
    const buf = () => new Float32Array(BLOCK);
    this.bus = {
      L: buf(),
      R: buf(),
      room: buf(),
      eL: buf(),
      eR: buf(),
      ducks: this.ducks,
      broken: new Set(),
      time: { bar: 2, beat: 0.5, pos: 0, step: 0 },
    };
    this.channels = new Map(); // 送り元が送り先より前に来る順
    this.route = name => this.channels.get(name) ?? null;
    /** 発散した音を止めたときに (トラック名, fx の名前か undefined) で呼ばれる */
    this.onBroken = null;
  }

  /** メッセージ: {defs} 音色, {events} 予定, {stop} 停止 */
  receive(msg) {
    if (msg.defs) for (const d of msg.defs) this.defs.set(d.id, d);
    if (msg.events) {
      this.queue.push(...msg.events);
      this.queue.sort((a, b) => a.at - b.at || (a.cfg ? -1 : 0) - (b.cfg ? -1 : 0));
    }
    if (msg.stop) {
      this.queue = [];
      for (const v of this.voices) v.endAt = min(v.endAt, v.age + 0.03 * this.sr);
      for (const c of this.channels.values()) c.stop();
    }
  }

  configure(cfg, at) {
    this.echo.set(cfg.echoTime, cfg.echoFeedback);
    this.reverb.set(cfg.room);
    this.level = cfg.master;
    this.bus.time = { bar: cfg.bar, beat: cfg.beat, pos: 0, step: 1 / (cfg.bar * this.sr) };
    this.origin = { at, pos: cfg.pos };
    const next = new Map();
    const wanted = new Set(cfg.channels.map(c => c.name));
    // 消えたトラックは、鳴り終わるまで fx ごと残す。先頭に置けば送り先より必ず前になる
    for (const [k, c] of this.channels)
      if (!wanted.has(k)) {
        c.gone = true;
        c.close();
        next.set(k, c);
      }
    for (const spec of cfg.channels) {
      const c = this.channels.get(spec.name) ?? new Channel(spec.name, this.sr);
      c.configure(spec);
      next.set(spec.name, c);
    }
    this.channels = next;
    for (const k of this.ducks.keys()) if (!cfg.ducks[k]) this.ducks.delete(k);
    for (const [k, d] of Object.entries(cfg.ducks))
      this.ducks.set(k, { buf: new Float32Array(BLOCK).fill(1), x: 1, y: 1, ...this.ducks.get(k), ...d });
  }

  trigger(ev) {
    const def = this.defs.get(ev.synth);
    if (!def) return null;
    if (this.voices.length >= MAX_VOICES) this.release(this.voices.shift());
    const v = this.pool.get(def.id)?.pop() ?? new Voice(def, this.sr);
    v.start(ev, this.lastFreq.get(ev.track), ev.at);
    this.lastFreq.set(ev.track, ev.freq);
    this.voices.push(v);
    return v;
  }

  release(v) {
    const p = this.pool.get(v.def.id) ?? [];
    if (p.length < 16) p.push(v);
    this.pool.set(v.def.id, p);
    if (this.pool.size > 64) this.pool.delete(this.pool.keys().next().value);
  }

  /** n は BLOCK 以下 */
  process(L, R, n) {
    const { bus, sr } = this;
    const end = this.frame + n;
    for (const k of ['L', 'R', 'room', 'eL', 'eR']) bus[k].fill(0);

    const fresh = [];
    while (this.queue.length && this.queue[0].at < end) {
      const ev = this.queue.shift();
      if (ev.cfg) this.configure(ev.cfg, ev.at);
      else if (ev.auto) this.channels.get(ev.track)?.set(ev.auto);
      else fresh.push(ev);
    }

    if (this.origin) bus.time.pos = this.origin.pos + (this.frame - this.origin.at) * bus.time.step;

    // ダッキング: 相手のトラックが鳴るたびに音量を沈め、時間をかけて戻す
    for (const d of this.ducks.values()) {
      const hits = fresh.filter(ev => ev.track === d.by).map(ev => ev.at - this.frame);
      for (let i = 0; i < n; i++) {
        if (hits.some(h => max(0, h) === i)) d.x = 0;
        const goal = 1 - d.depth * (1 - d.x) * (1 - d.x);
        d.y += (goal - d.y) * 0.01;
        d.buf[i] = d.y;
        d.x = min(1, d.x + 1 / (d.time * sr));
      }
    }

    for (const c of this.channels.values()) {
      c.L.fill(0);
      c.R.fill(0);
    }
    const playing = this.voices.slice();
    this.voices = [];
    const keep = playing.filter(v => v.render(0, n, bus, this.route(v.track) ?? bus) || (this.release(v), false));
    this.voices = keep;
    for (const ev of fresh) {
      const v = this.trigger(ev);
      if (v && !v.render(min(n - 1, max(0, ev.at - this.frame)), n, bus, this.route(ev.track) ?? bus)) {
        this.voices.pop();
        this.release(v);
      }
    }

    const report = (t, fx) => this.onBroken?.(t, fx);
    for (const [k, c] of this.channels) {
      c.run(n, bus.time, this.ducks.get(k)?.buf, this.route, bus, report);
      if (c.gone && c.quiet > sr * 0.5 && !this.voices.some(v => v.track === k)) this.channels.delete(k);
    }
    if (bus.broken.size) {
      for (const t of bus.broken) this.onBroken?.(t);
      bus.broken.clear();
    }

    this.echo.run(bus.eL, bus.eR, bus.L, bus.R, n);
    this.reverb.run(bus.room, bus.L, bus.R, n);

    // 全体の音量と、割れを防ぐリミッター
    for (let i = 0; i < n; i++) {
      this.master += (this.level - this.master) * 0.001;
      const l = bus.L[i] * this.master;
      const r = bus.R[i] * this.master;
      const m = max(abs(l), abs(r));
      this.env = m > this.env ? this.env + (m - this.env) * 0.2 : this.env * 0.99992;
      const g = this.env > 0.85 ? 0.85 / this.env : 1;
      L[i] = softclip(l * g);
      R[i] = softclip(r * g);
    }
    this.frame = end;
  }
}
const softclip = x => (abs(x) < 0.85 ? x : Math.sign(x) * (0.85 + 0.15 * tanh((abs(x) - 0.85) / 0.15)));
