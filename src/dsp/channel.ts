// トラックごとの通り道。音色が出した音に fx をかけ、送り先へ流す。

import type { Auto, ChannelSpec, Def, FxSpec, OnBroken } from './protocol.ts';
import { type Buf, type Graph, type Host, BLOCK, instantiate, deriveSeed } from './synth.ts';

/** 左右の音の置き場 */
export interface Pair {
  L: Float32Array | Float64Array;
  R: Float32Array | Float64Array;
}
/** 曲の中の時刻。bar と beat は秒数、pos は小節の位置で、1 サンプルに step 進む */
export interface Time {
  bar: number;
  beat: number;
  pos: number;
  step: number;
}

const { min, max, abs } = Math;
const LOUD = 20; // fx の出力がこれを超えたら発散とみなす(ふくらみ切るまで待つと大音量が続く)

/** 目標へ滑らかに近づく値。急に変えると出る雑音を防ぐ */
export class Glide {
  private v: number;
  goal: number;
  private readonly sr: number;
  private k: number;
  readonly buf: Buf;
  /** buf がすべて goal になっている */
  private flat = true;
  constructor(v: number, sr: number, time = 0.01) {
    this.v = this.goal = v;
    this.sr = sr;
    this.k = 1 - Math.exp(-1 / (time * sr));
    this.buf = new Float64Array(BLOCK).fill(v);
  }
  moveToward(v: number, time: number): void {
    this.goal = v;
    this.k = 1 - Math.exp(-1 / (time * this.sr));
  }
  /** いまの値 */
  get now(): number {
    return this.v;
  }
  jump(v: number): void {
    this.v = this.goal = v;
    this.flat = false;
  }
  /** 1 ブロックぶん進める */
  run(n: number): Buf {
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
class Effect implements Host {
  readonly key: string;
  readonly def: Def;
  private readonly sr: number;
  base = 0;
  gate = Infinity;
  broken = false;
  age = 0;
  /** 外され始めてからのサンプル数。0 なら使っている */
  leaving = 0;
  /** いまの混ぜる量と引数。同じ設定なら、発散した fx を作り直さない */
  sig = '';
  readonly mix: Glide;
  readonly params: Record<string, Glide> = {};
  private readonly inputs: { in: [Buf, Buf]; t: Buf; bar: Buf; beat: Buf; pos: Buf };
  private readonly nodes: Graph['nodes'];
  private readonly states: Graph['states'];
  private readonly L: Buf;
  private readonly R: Buf;
  constructor(spec: FxSpec, sr: number) {
    this.key = spec.key;
    this.def = spec.def;
    this.sr = sr;
    this.mix = new Glide(0, sr);
    const makeBuf = () => new Float64Array(BLOCK);
    this.inputs = { in: [makeBuf(), makeBuf()], t: makeBuf(), bar: makeBuf(), beat: makeBuf(), pos: makeBuf() };
    for (const { name, value } of spec.def.params) this.params[name] = new Glide(value, sr);
    const given = Object.entries(this.params).map(([name, p]) => [name, p.buf] as const);
    const g = instantiate(spec.def.body, sr, this, { ...this.inputs, ...Object.fromEntries(given) });
    this.nodes = g.nodes;
    this.states = g.states;
    this.L = g.out;
    this.R = g.outR ?? g.out;
    this.nodes.forEach((n, k) => n.reset?.(deriveSeed(20011, k)));
  }

  /** 書き換える前の fx から、同じ名前の部品の記憶を引き継ぐ */
  adopt(old: Effect): void {
    if (old.broken) return;
    for (const [key, node] of this.states) {
      const o = old.states.get(key);
      if (o?.save) node.load?.(o.save());
    }
    for (const [k, p] of Object.entries(this.params))
      if (old.params[k]) {
        const g = p.goal;
        p.jump(old.params[k].now);
        p.goal = g;
      }
    this.mix.jump(old.mix.now);
    this.age = old.age;
  }

  /** L, R をその場で書き換える */
  run(L: Buf, R: Buf, n: number, time: Time): void {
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
  readonly name: string;
  private readonly sr: number;
  private fx: Effect[] = [];
  private sends = new Map<string, Glide>();
  private to: string | null = null;
  /** トラックが消えた。鳴り終わるまで残してある */
  gone = false;
  readonly L = new Float64Array(BLOCK);
  readonly R = new Float64Array(BLOCK);
  private readonly level: Glide;
  private readonly open: Glide;
  /** 音がなくなってからのサンプル数 */
  quiet = 0;
  private first = true;
  constructor(name: string, sr: number) {
    this.name = name;
    this.sr = sr;
    this.level = new Glide(1, sr);
    this.open = new Glide(1, sr);
  }

  /** 余韻を残しながら閉じる。鳴り続ける fx があっても必ず静かになる */
  close(): void {
    this.open.moveToward(0, 1.5);
  }
  /** 演奏の停止。発散して外した fx は捨て、次の再生で作り直す */
  stop(): void {
    this.close();
    this.fx = this.fx.filter(e => !e.broken);
  }

  /** s の fx。いまの was をそのまま使えなければ、作って記憶を引き継ぐ */
  private makeEffect(s: FxSpec, sig: string, was: Effect | undefined): Effect {
    if (was && was.def.id === s.def.id && !(was.broken && was.sig !== sig)) return was;
    const e = new Effect(s, this.sr);
    if (was) e.adopt(was);
    else if (this.first) e.mix.jump(s.mix);
    return e;
  }
  configure(spec: ChannelSpec): void {
    if (spec.hush) this.close();
    else this.open.moveToward(1, 0.01);
    this.gone = false;
    this.to = spec.to;
    this.quiet = 0;
    const old = new Map(this.fx.map(e => [e.key, e]));
    const next: Effect[] = [];
    for (const s of spec.fx) {
      const sig = JSON.stringify([s.mix, s.params]);
      const e = this.makeEffect(s, sig, old.get(s.key));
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
    const sends = new Map<string, Glide>();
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
  set({ slot, name, v }: Auto): void {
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
  private get asleep(): boolean {
    return this.quiet > this.sr * 11;
  }

  /** 溜まった音に fx をかけて流す。findChannel(名前) は送り先の Channel か null(= 全体の出口) */
  run(
    n: number,
    time: Time,
    duck: Float32Array | undefined,
    findChannel: (name: string) => Channel | null,
    master: Pair,
    report: OnBroken,
  ): void {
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
      const c = findChannel(to);
      const a = g.run(n);
      if (c)
        for (let i = 0; i < n; i++) {
          c.L[i] += L[i] * a[i];
          c.R[i] += R[i] * a[i];
        }
    }
    const out: Pair = (this.to && findChannel(this.to)) || master;
    for (let i = 0; i < n; i++) {
      out.L[i] += L[i];
      out.R[i] += R[i];
    }
  }
}
