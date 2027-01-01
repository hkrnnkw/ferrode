// トラックごとの通り道。音色が出した音に fx をかけ、送り先へ流す。

import { BLOCK, instantiate, seedAt } from './synth.ts';

const { min, max, abs } = Math;
const LOUD = 20; // fx の出力がこれを超えたら発散とみなす(ふくらみ切るまで待つと大音量が続く)

/** 目標へ滑らかに近づく値。急に変えると出る雑音を防ぐ */
export class Glide {
  constructor(v, sr, time = 0.01) {
    this.v = this.goal = v;
    this.sr = sr;
    this.k = 1 - Math.exp(-1 / (time * sr));
    this.buf = new Float64Array(BLOCK).fill(v);
    this.flat = true;
  }
  toward(v, time) {
    this.goal = v;
    this.k = 1 - Math.exp(-1 / (time * this.sr));
  }
  jump(v) {
    this.v = this.goal = v;
    this.flat = false;
  }
  /** 1 ブロックぶん進める */
  run(n) {
    const { buf, goal, k } = this;
    if (this.v === goal) {
      if (!this.flat) {
        buf.fill(goal);
        this.flat = true;
      }
      return buf;
    }
    this.flat = false;
    let v = this.v;
    for (let i = 0; i < n; i++) {
      v += (goal - v) * k;
      buf[i] = v;
    }
    this.v = abs(goal - v) < 1e-7 ? goal : v;
    return buf;
  }
}

/** 鳴り続ける fx 1 つ */
class Effect {
  constructor(spec, sr) {
    this.key = spec.key;
    this.def = spec.def;
    this.sr = sr;
    this.base = 0;
    this.gate = Infinity;
    this.broken = false;
    this.age = 0;
    this.leaving = 0;
    this.mix = new Glide(0, sr);
    this.params = {};
    const buf = () => new Float64Array(BLOCK);
    this.inputs = { in: [buf(), buf()], t: buf(), bar: buf(), beat: buf(), pos: buf() };
    for (const { name, value } of spec.def.params) {
      this.params[name] = new Glide(value, sr);
      this.inputs[name] = this.params[name].buf;
    }
    const g = instantiate(spec.def.body, sr, this, this.inputs);
    this.nodes = g.nodes;
    this.states = g.states;
    this.L = g.out;
    this.R = g.outR ?? g.out;
    this.nodes.forEach((n, k) => n.reset?.(seedAt(20011, k)));
  }

  /** 書き換える前の fx から、同じ名前の部品の記憶を引き継ぐ */
  adopt(old) {
    if (old.broken) return;
    for (const [key, node] of this.states) {
      const o = old.states.get(key);
      if (o) node.load(o.save());
    }
    for (const [k, p] of Object.entries(this.params))
      if (old.params[k]) {
        const g = p.goal;
        p.jump(old.params[k].v);
        p.goal = g;
      }
    this.mix.jump(old.mix.v);
    this.age = old.age;
  }

  /** L, R をその場で書き換える */
  run(L, R, n, time) {
    if (this.broken) return;
    const {
      in: [il, ir],
      t,
      bar,
      beat,
      pos,
    } = this.inputs;
    for (let i = 0; i < n; i++) {
      il[i] = L[i];
      ir[i] = R[i];
      t[i] = (this.age + i) / this.sr;
      pos[i] = time.pos + i * time.step;
    }
    if (bar[0] !== time.bar || beat[0] !== time.beat) {
      bar.fill(time.bar);
      beat.fill(time.beat);
    }
    for (const p of Object.values(this.params)) p.run(n);
    this.base = this.age;
    for (const x of this.nodes) x.run(0, n);
    this.age += n;
    if (this.broken) return;
    const mix = this.mix.run(n);
    const ol = this.L;
    const or = this.R;
    for (let i = 0; i < n; i++) {
      const l = ol[i];
      const r = or[i];
      if (!(l < LOUD && l > -LOUD && r < LOUD && r > -LOUD)) {
        this.broken = true;
        return;
      }
      L[i] += (l - L[i]) * mix[i];
      R[i] += (r - R[i]) * mix[i];
    }
  }
}

export class Channel {
  constructor(name, sr) {
    this.name = name;
    this.sr = sr;
    this.fx = [];
    this.sends = new Map();
    this.to = null;
    this.gone = false;
    this.L = new Float64Array(BLOCK);
    this.R = new Float64Array(BLOCK);
    this.level = new Glide(1, sr);
    this.open = new Glide(1, sr);
    this.quiet = 0;
    this.first = true;
  }

  /** 余韻を残しながら閉じる。鳴り続ける fx があっても必ず静かになる */
  close() {
    this.open.toward(0, 1.5);
  }
  /** 演奏の停止。発散して外した fx は捨て、次の再生で作り直す */
  stop() {
    this.close();
    this.fx = this.fx.filter(e => !e.broken);
  }

  configure(spec) {
    if (spec.hush) this.close();
    else this.open.toward(1, 0.01);
    this.gone = false;
    this.to = spec.to;
    this.quiet = 0;
    const old = new Map(this.fx.map(e => [e.key, e]));
    const next = [];
    for (const s of spec.fx) {
      let e = old.get(s.key);
      const sig = JSON.stringify([s.mix, s.params]);
      if (!e || e.def.id !== s.def.id || (e.broken && e.sig !== sig)) {
        const was = e;
        e = new Effect(s, this.sr);
        if (was) e.adopt(was);
        else if (this.first) e.mix.jump(s.mix);
      }
      e.mix.goal = s.mix;
      e.leaving = 0;
      e.sig = sig;
      for (const [k, v] of Object.entries(s.params)) {
        e.params[k].goal = v;
        if (e.age === 0 && !old.has(s.key)) e.params[k].jump(v);
      }
      old.delete(s.key);
      next.push(e);
    }
    // 消えた fx は、元の位置で薄めてから外す
    for (const e of old.values())
      if (!e.broken) {
        e.mix.goal = 0;
        e.leaving ||= 1;
        next.splice(min(next.length, this.fx.indexOf(e)), 0, e);
      }
    this.fx = next;
    const sends = new Map();
    for (const { to, amount } of spec.sends) {
      const g = this.sends.get(to) ?? new Glide(this.first ? amount : 0, this.sr);
      g.goal = amount;
      sends.set(to, g);
    }
    this.sends = sends;
    this.level.goal = spec.level;
    if (this.first) this.level.jump(spec.level);
    this.first = false;
  }

  /** 途中で動く値。slot は fx の名前、'level'、または 'send:送り先' */
  set({ slot, name, v }) {
    if (slot === 'level') this.level.goal = v;
    else if (slot.startsWith('send:')) {
      const g = this.sends.get(slot.slice(5));
      if (g) g.goal = v;
    } else {
      const e = this.fx.find(x => x.key === slot && !x.leaving);
      if (e) (name ? e.params[name] : e.mix).goal = v;
    }
  }

  /** 音がなく fx の余韻も消えていれば、計算を休む(いちばん長い delay の 10 秒より後) */
  get asleep() {
    return this.quiet > this.sr * 11;
  }

  /** 溜まった音に fx をかけて流す。route(名前) は送り先の Channel か null(= 全体の出口) */
  run(n, time, duck, route, master, report) {
    const { L, R } = this;
    let m = 0;
    for (let i = 0; i < n; i++) m = max(m, abs(L[i]), abs(R[i]));
    if (m > 1e-6) this.quiet = 0;
    if (this.asleep) return;
    for (const e of this.fx) {
      const was = e.broken;
      e.run(L, R, n, time);
      if (e.broken && !was) report(this.name, e.def.name);
      if (e.leaving) e.leaving += n;
    }
    if (this.fx.some(e => e.leaving > this.sr * 0.15)) this.fx = this.fx.filter(e => !(e.leaving > this.sr * 0.15));
    const lv = this.level.run(n);
    const open = this.open.run(n);
    m = 0;
    for (let i = 0; i < n; i++) {
      const g = (duck ? lv[i] * duck[i] : lv[i]) * open[i];
      L[i] *= g;
      R[i] *= g;
      m = max(m, abs(L[i]), abs(R[i]));
    }
    this.quiet = m > 1e-6 ? 0 : this.quiet + n;
    for (const [to, g] of this.sends) {
      const c = route(to);
      const a = g.run(n);
      if (c)
        for (let i = 0; i < n; i++) {
          c.L[i] += L[i] * a[i];
          c.R[i] += R[i] * a[i];
        }
    }
    const out = (this.to && route(this.to)) || master;
    for (let i = 0; i < n; i++) {
      out.L[i] += L[i];
      out.R[i] += R[i];
    }
  }
}
