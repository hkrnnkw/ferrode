// 音色の部品。synth の式の関数 1 つが、ここの部品 1 つに対応する。
// 各部品は 128 サンプルの区間を run(a, b) でまとめて計算する。
// ただし self を通る輪の中だけは、1 サンプルずつ run(i, i + 1) で回す(下の instantiate)。
// そのため部品は「a が音の先頭」と仮定せず、経過時間は host.base + i で求める。

import type { Body, Expr, Operator } from './protocol.ts';
import type { PartName, WireName } from './parts.ts';

export const BLOCK = 128;

export type Buf = Float64Array<ArrayBuffer>;
/** 部品の記憶。引き継ぐのは同じ部品どうしなので、形は部品ごとに決まっている */
type State = number | number[] | Buf | { buf: Buf; w: number };
/** 音がいつまで続くか(秒)。abs は発音から、gate は音の長さが終わってから */
interface Tail {
  abs?: number;
  gate?: number;
}
/** 動いている部品 1 つ */
export interface Unit {
  run(a: number, b: number): void;
  reset?(seed: number): void;
  getTail?(i: number): Tail;
  save?(): State;
  load?(v: State): void;
}
/** 部品を持つもの(音 1 つか、fx 1 つ)。区間の添字 i は、発音から base + i 番目のサンプル */
export interface Host {
  base: number;
  /** 音の長さ(サンプル) */
  gate: number;
  /** 発散した */
  broken: boolean;
}
/** o に書き出す部品を作る */
type Make = (o: Buf, args: Buf[], sr: number, host: Host) => Unit;
const TAU = Math.PI * 2;
const { sin, tan, tanh, abs, exp, min, max, floor, pow, PI } = Math;

/** 段差を滑らかにして折り返し雑音を抑える(polyBLEP) */
const computeBlep = (p: number, d: number) => {
  if (p < d) {
    const x = p / d;
    return x + x - x * x - 1;
  }
  if (p > 1 - d) {
    const x = (p - 1) / d;
    return x * x + x + x + 1;
  }
  return 0;
};

/** TPT 状態変数フィルター。cutoff を速く動かしても安定する。式は Andrew Simper(Cytomic)が公開したもの */
export class SVF {
  readonly sr: number;
  s1 = 0;
  s2 = 0;
  private cut = -1;
  private res = -1;
  private k = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  constructor(sr: number) {
    this.sr = sr;
  }
  reset(): void {
    this.s1 = this.s2 = 0;
    this.cut = -1;
    this.res = -1;
  }
  set(cut: number, res: number): void {
    if (cut === this.cut && res === this.res) return;
    this.cut = cut;
    this.res = res;
    const g = tan(PI * min(0.49, max(10, cut) / this.sr));
    this.k = 2 - 1.96 * min(1, max(0, res));
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }
  /** mode: 0 = 低域, 1 = 帯域, 2 = 高域 */
  tick(x: number, mode: 0 | 1 | 2): number {
    const v3 = x - this.s2;
    const v1 = this.a1 * this.s1 + this.a2 * v3;
    const v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
    this.s1 = 2 * v1 - this.s1;
    this.s2 = 2 * v2 - this.s2;
    return mode === 0 ? v2 : mode === 1 ? v1 * this.k : x - this.k * v1 - v2;
  }
}

/** 位相 p(0〜1)、1 サンプルの進み d、幅 w から波形を作る */
const makeOsc =
  (shape: (p: number, d: number, w: number) => number): Make =>
  (o, [f, w], sr) => {
    let p = 0;
    return {
      reset() {
        p = 0;
      },
      save: () => p,
      load(v: number) {
        p = v;
      },
      run(a, b) {
        for (let i = a; i < b; i++) {
          const d = min(0.5, abs(f[i]) / sr);
          o[i] = shape(p, d, w ? w[i] : 0);
          p += d;
          if (p >= 1) p -= 1;
        }
      },
    };
  };
const shapePulse = (p: number, d: number, w: number) => {
  let q = p + 1 - w;
  if (q >= 1) q -= 1;
  return (p < w ? 1 : -1) + computeBlep(p, d) - computeBlep(q, d) - (2 * w - 1);
};

const mapEach =
  (f: (x: number, y: number, z: number) => number): Make =>
  (o, [x, y, z]) => ({
    run(a, b) {
      for (let i = a; i < b; i++) o[i] = f(x[i], y ? y[i] : 0, z ? z[i] : 0);
    },
  });

const makeFilter =
  (mode: 0 | 1 | 2): Make =>
  (o, [x, c, q], sr) => {
    const f = new SVF(sr);
    return {
      reset() {
        f.reset();
      },
      save: () => [f.s1, f.s2],
      load([x1, x2]: number[]) {
        f.s1 = x1;
        f.s2 = x2;
      },
      run(a, b) {
        for (let i = a; i < b; i++) {
          if (i === a || !(i & 7)) f.set(c[i], q[i]);
          o[i] = f.tick(x[i], mode);
        }
      },
    };
  };

// よく使う演算は専用のループにする(関数を渡す mapEach は最適化されにくく、数倍遅い)
const mul: Make = (o, [x, y]) => ({
  run(a, b) {
    for (let i = a; i < b; i++) o[i] = x[i] * y[i];
  },
});
const add: Make = (o, [x, y]) => ({
  run(a, b) {
    for (let i = a; i < b; i++) o[i] = x[i] + y[i];
  },
});
const sub: Make = (o, [x, y]) => ({
  run(a, b) {
    for (let i = a; i < b; i++) o[i] = x[i] - y[i];
  },
});

/** exp(-k * n / len) を n から始めて b-a 個。exp は区間に 1 回だけ計算する */
const fall = (o: Buf, a: number, b: number, n: number, len: number, k: number, scale: number, base: number) => {
  const r = exp(-k / len);
  let v = exp((-k * n) / len) * scale;
  for (let i = a; i < b; i++) {
    o[i] = base + v;
    v *= r;
  }
};

const R = 6.9; // exp(-6.9) ≒ -60dB

/** 部品の計算。名前と引数は parts.ts にある。記憶を持つ部品の save / load は、演奏中に fx を書き換えたときの引き継ぎに使う */
const MAKERS: Record<Exclude<PartName, WireName>, Make> = {
  sine: (o, [f, m], sr) => {
    let p = 0;
    return {
      reset() {
        p = 0;
      },
      save: () => p,
      load(v: number) {
        p = v;
      },
      run(a, b) {
        for (let i = a; i < b; i++) {
          o[i] = sin(TAU * p + m[i]);
          p += f[i] / sr;
          p -= floor(p);
        }
      },
    };
  },
  saw: makeOsc((p, d) => 2 * p - 1 - computeBlep(p, d)),
  tri: makeOsc(p => 1 - 4 * abs(p - 0.5)),
  square: makeOsc((p, d) => shapePulse(p, d, 0.5)),
  pulse: makeOsc((p, d, w) => shapePulse(p, d, min(0.98, max(0.02, w)))),
  supersaw: (o, [f, det], sr) => {
    // ずれの比は Adam Szabo, How to Emulate the Super Saw の測定値を丸めたもの
    const off = [0, -0.11, 0.11, -0.063, 0.063, -0.02, 0.02];
    const p = new Float64Array(7);
    return {
      reset() {
        for (let k = 0; k < 7; k++) p[k] = (k * 0.381966) % 1;
      },
      save: () => p,
      load(v: Buf) {
        p.set(v);
      },
      run(a, b) {
        for (let i = a; i < b; i++) {
          let s = 0;
          for (let k = 0; k < 7; k++) {
            const d = min(0.5, (f[i] * (1 + off[k] * det[i])) / sr);
            let q = p[k];
            s += 2 * q - 1;
            if (q < d) {
              const x = q / d;
              s -= x + x - x * x - 1;
            } else if (q > 1 - d) {
              const x = (q - 1) / d;
              s -= x * x + x + x + 1;
            }
            q += d;
            p[k] = q >= 1 ? q - 1 : q;
          }
          o[i] = s * 0.3;
        }
      },
    };
  },
  noise: o => {
    let s = 1;
    return {
      reset(seed) {
        s = seed || 1;
      },
      save: () => s,
      load(v: number) {
        s = v;
      },
      run(a, b) {
        for (let i = a; i < b; i++) {
          s ^= s << 13;
          s ^= s >>> 17;
          s ^= s << 5;
          o[i] = s / 2147483648;
        }
      },
    };
  },
  hold: (o, [r], sr) => {
    let p = 1;
    let v = 0;
    let s = 1;
    return {
      reset(seed) {
        p = 1;
        s = seed || 1;
      },
      save: () => [p, v, s],
      load(x: number[]) {
        [p, v, s] = x;
      },
      run(a, b) {
        for (let i = a; i < b; i++) {
          if (p >= 1) {
            p -= 1;
            s ^= s << 13;
            s ^= s >>> 17;
            s ^= s << 5;
            v = s / 2147483648;
          }
          o[i] = v;
          p += r[i] / sr;
        }
      },
    };
  },
  string: (o, [f, br, tm], sr) => {
    const size = 4096;
    const buf = new Float32Array(size);
    let w = 0;
    let lp = 0;
    let left = 0;
    let fresh = true;
    let seed = 1;
    let n1 = 0;
    return {
      reset(s) {
        buf.fill(0);
        w = lp = n1 = 0;
        fresh = true;
        seed = s || 1;
      },
      getTail: i => ({ abs: tm[i] }),
      run(a, b) {
        for (let i = a; i < b; i++) {
          const c = 0.5 + 0.49 * br[i];
          // 減衰用フィルターの遅れ (1-c)/c を差し引かないと音程が下がる
          const d = min(size - 2, max(2, sr / max(20, f[i]) - (1 - c) / c));
          if (fresh) {
            left = d;
            fresh = false;
          }
          let x = 0;
          if (left > 0) {
            seed ^= seed << 13;
            seed ^= seed >>> 17;
            seed ^= seed << 5;
            const n = seed / 2147483648;
            n1 += (n - n1) * (0.15 + 0.85 * br[i]);
            x = n1;
            left--;
          }
          const rp = w - d + size * 2;
          const k = floor(rp);
          const fr = rp - k;
          const y = buf[k % size] * (1 - fr) + buf[(k + 1) % size] * fr;
          lp = y * c + lp * (1 - c);
          const v = x + lp * exp((-R * d) / (sr * max(0.02, tm[i])));
          buf[w % size] = v;
          w = (w + 1) % size;
          o[i] = v;
        }
      },
    };
  },

  // 記憶。self と組み合わせてフィルターや弦を作る
  prev: (o, [x]) => {
    let z = 0;
    return {
      reset() {
        z = 0;
      },
      save: () => z,
      load(v: number) {
        z = v;
      },
      run(a, b) {
        for (let i = a; i < b; i++) {
          const v = x[i];
          o[i] = z;
          z = v;
        }
      },
    };
  },
  delay: (o, [x, tm, mx], sr) => {
    const most = min(10, max(0, mx[0])) * sr;
    const size = Math.ceil(most) + 2;
    let w = 0;
    let buf = new Float64Array(size);
    return {
      reset() {
        buf.fill(0);
        w = 0;
      },
      save: () => ({ buf, w }),
      load(old: { buf: Buf; w: number }) {
        const n = old.buf.length;
        if (n === size) {
          buf = old.buf;
          w = old.w;
          return;
        } // 古い方はもう使わないので、写さずに譲り受ける
        buf.fill(0);
        w = 0;
        for (let i = 1; i < min(n, size); i++) buf[size - i] = old.buf[(old.w - i + n) % n];
      },
      run(a, b) {
        for (let i = a; i < b; i++) {
          buf[w] = x[i];
          const d = tm[i] * sr;
          const c = d > 0 ? min(most, d) : 0;
          const k = floor(c);
          const f = c - k;
          let r = w - k;
          if (r < 0) r += size;
          const q = r === 0 ? size - 1 : r - 1;
          o[i] = buf[r] * (1 - f) + buf[q] * f;
          if (++w === size) w = 0;
        }
      },
    };
  },

  lpf: makeFilter(0),
  bpf: makeFilter(1),
  hpf: makeFilter(2),

  adsr: (o, [A, D, S, Rl], sr, host) => {
    let v = 0;
    let rel = -1;
    return {
      reset() {
        v = 0;
        rel = -1;
      },
      getTail: i => ({ gate: Rl[i] }),
      run(a, b) {
        const at = max(1, A[a] * sr);
        const n0 = host.base;
        let i = a;
        for (; i < b && n0 + i < at && n0 + i < host.gate; i++) o[i] = v = (n0 + i) / at;
        const e = min(b, max(i, host.gate - n0));
        if (i < e) {
          fall(o, i, e, n0 + i - at, max(1, D[a] * sr), R, 1 - S[a], S[a]);
          v = o[e - 1];
        }
        if (e < b) {
          if (rel < 0) rel = v;
          fall(o, e, b, n0 + e - host.gate, max(1, Rl[a] * sr), R, rel, 0);
        }
      },
    };
  },
  perc: (o, [A, D], sr, host) => ({
    getTail: i => ({ abs: A[i] + D[i] }),
    run(a, b) {
      const at = max(1, A[a] * sr);
      const n0 = host.base;
      let i = a;
      for (; i < b && n0 + i < at; i++) o[i] = (n0 + i) / at;
      if (i < b) fall(o, i, b, n0 + i - at, max(1, D[a] * sr), R, 1, 0);
    },
  }),
  decay: (o, [D], sr, host) => ({
    getTail: i => ({ abs: D[i] }),
    run(a, b) {
      fall(o, a, b, host.base + a, max(1, D[a] * sr), R, 1, 0);
    },
  }),
  ramp: (o, [x, y, T], sr, host) => ({
    run(a, b) {
      fall(o, a, b, host.base + a, max(1, T[a] * sr), 5, x[a] - y[a], y[a]);
    },
  }),

  amp: mul,
  drive: (o, [x, k]) => ({
    run(a, b) {
      const g = max(0.01, k[a]);
      const n = 1 / tanh(max(0.5, g));
      for (let i = a; i < b; i++) o[i] = tanh(x[i] * g) * n;
    },
  }),
  tanh: mapEach(x => tanh(x)),
  fold: mapEach((x, k) => sin((x * k * PI) / 2)),
  crush: mapEach((x, b) => {
    const q = pow(2, b - 1);
    return Math.round(x * q) / q;
  }),
  mix: mapEach((x, y, k) => x * (1 - k) + y * k),
  abs: mapEach(x => abs(x)),
  min: mapEach((x, y) => min(x, y)),
  max: mapEach((x, y) => max(x, y)),
  pow: mapEach((x, y) => pow(max(0, x), y)),
  exp: mapEach(x => exp(min(80, x))),
  tan: mapEach(x => tan(x)),
  frac: mapEach(x => x - floor(x)),
  floor: mapEach(x => floor(x)),
};

const OPERATORS: Record<Operator, Make> = {
  add,
  sub,
  mul,
  div: mapEach((x, y) => (abs(y) < 1e-9 ? 0 : x / y)),
  lt: mapEach((x, y) => (x < y ? 1 : 0)),
  gt: mapEach((x, y) => (x > y ? 1 : 0)),
};

const LIMIT = 1e9; // self がこれを超えたら発散とみなす

/** 部品ごとに違う乱数の種。同じ種だと pair(noise, noise) が左右で同じ音になる */
export const deriveSeed = (seed: number, k: number): number =>
  (Math.imul(seed ^ (k + 1), 0x9e3779b1) ^ (seed >>> 13)) | 0 || 1;

/**
 * self を通る輪。中の部品を 1 サンプルずつ順に回し、出力を次のサンプルの self に渡す。
 * ブロック単位で回すと self が 128 サンプル遅れ、高い音の弦やフィルターを作れない。
 * selfs と outs は、左右があれば 2 本ずつになる。
 */
function makeLoop(inside: Unit[], selfs: Buf[], outs: Buf[], host: Host): Unit {
  const last: number[] = selfs.map(() => 0);
  const wide = selfs.length > 1;
  const [s0, s1] = selfs;
  const [o0, o1] = outs;
  const check = (o: Buf, i: number) => {
    const v = o[i];
    if (v < LIMIT && v > -LIMIT) return v > 1e-30 || v < -1e-30 ? v : 0;
    o[i] = 0;
    host.broken = true; // NaN もここに来る
    return 0;
  };
  return {
    reset(seed) {
      last.fill(0);
      inside.forEach((n, k) => n.reset?.(deriveSeed(seed, k)));
    },
    save: () => last,
    load(v: number[]) {
      for (let c = 0; c < last.length; c++) last[c] = v[c % v.length];
    },
    getTail(i) {
      const t = { abs: 0, gate: 0 };
      for (const n of inside) {
        const x = n.getTail?.(i);
        if (x) {
          t.abs = max(t.abs, x.abs ?? 0);
          t.gate = max(t.gate, x.gate ?? 0);
        }
      }
      return t;
    },
    run(a, b) {
      const count = inside.length;
      for (let i = a; i < b; i++) {
        s0[i] = last[0];
        if (wide) s1[i] = last[1];
        for (let k = 0; k < count; k++) inside[k].run(i, i + 1);
        last[0] = check(o0, i);
        if (wide) last[1] = check(o1, i);
      }
    },
  };
}

/** 名前ごとの本数 */
type Widths = Record<string, number>;
/** 式の結果が 1 本(モノラル)か 2 本(左右)か */
function measureWidth(e: Expr, env: Widths, ambient: Widths): number {
  const measure = (x: Expr) => measureWidth(x, env, ambient);
  switch (e.op) {
    case 'num':
    case 'left':
    case 'right':
    case 'mono':
      return 1;
    case 'pair':
      return 2;
    case 'var':
      return env[e.v];
    case 'let': {
      const inner: Widths = { ...env };
      for (const b of e.binds) inner[b.name] = measureWidth(b.expr, inner, ambient);
      return measureWidth(e.body, inner, ambient);
    }
    case 'user': {
      const inner: Widths = { ...ambient };
      e.params.forEach((p, i) => {
        inner[p] = measure(e.args[i]);
      });
      return measureBodyWidth(e, inner, ambient);
    }
    default:
      return max(1, ...e.args.map(measure));
  }
}
/** self の本数は結果の本数と同じ。まず 1 本と仮定して調べる */
const measureBodyWidth = (def: Body, env: Widths, ambient: Widths) =>
  measureWidth(def.body, { ...env, self: 1 }, ambient);

/** self を通る輪 1 つの目印 */
type Loop = object;
/** その部品が依存している輪 */
type Deps = Set<Loop>;
/** 式の途中の結果。1 本か、左右の 2 本 */
interface Signal {
  bufs: Buf[];
  deps: Deps;
}
type Env = Record<string, Signal>;
/** 部品と、それが依存している輪 */
type Wired = { node: Unit; deps: Deps };
/** 部品に、書き換えた後も変わらない名前を付ける */
type Naming = (name: string) => string;
/** 組み立てた部品の列。順に回すと out(右は outR)に音が入る */
export interface Graph {
  out: Buf;
  outR: Buf | null;
  nodes: Unit[];
  /** 記憶を持つ部品 */
  states: Map<string, Unit>;
}

/**
 * 音色や fx を部品の列に組み立てる。
 * inputs は名前ごとのバッファで、左右があるものは [左, 右]。
 *
 * - 関数の呼び出しはその場に展開するので、同じ関数でも呼び出した箇所ごとに別の状態を持つ
 * - 引数に左右があれば、部品を左右ぶん作る
 * - 部品には「hall/comb#1/delay#0」のような名前を付ける。書き換えた後も同じ名前の部品へ記憶を引き継ぐ
 */
export function instantiate(expr: Body, sr: number, host: Host, inputs: Record<string, Buf | [Buf, Buf]>): Graph {
  const states = new Map<string, Unit>();
  const none: Deps = new Set();
  const mergeDeps = (list: Deps[]): Deps => {
    const live = list.filter(d => d.size);
    return live.length < 2 ? (live[0] ?? none) : new Set(live.flatMap(d => [...d]));
  };
  const makeNaming = (path: string): Naming => {
    const seen: Record<string, number> = {};
    return name => `${path}/${name}#${(seen[name] = (seen[name] ?? -1) + 1)}`;
  };
  const add = (
    nodes: Wired[],
    op: Exclude<PartName, WireName> | Operator,
    args: Buf[],
    deps: Deps,
    key?: string,
  ): Buf => {
    const buf = new Float64Array(BLOCK);
    const node = (op in OPERATORS ? OPERATORS[op as Operator] : MAKERS[op as keyof typeof MAKERS])(buf, args, sr, host);
    if (key && node.save) states.set(key, node);
    nodes.push({ node, deps });
    return buf;
  };
  const makeConstant = (v: number) => new Float64Array(BLOCK).fill(v);

  /** 部品は nodes に足していく */
  const build = (e: Expr, env: Env, makeName: Naming, nodes: Wired[]): Signal => {
    switch (e.op) {
      case 'num':
        return { bufs: [makeConstant(e.v)], deps: none };
      case 'var':
        return env[e.v];
      case 'let': {
        const inner: Env = { ...env };
        for (const b of e.binds) inner[b.name] = build(b.expr, inner, makeName, nodes);
        return build(e.body, inner, makeName, nodes);
      }
      case 'user': {
        const inner: Env = { ...ambient };
        const path = makeName(e.name);
        e.params.forEach((p, i) => {
          inner[p] = build(e.args[i], env, makeName, nodes);
        });
        return buildBody(e, inner, path, nodes);
      }
    }
    const { op } = e;
    const args = e.args.map(a => build(a, env, makeName, nodes));
    const [x, y] = args;
    const mixToMono = (v: Signal) =>
      v.bufs.length === 1
        ? v.bufs[0]
        : add(nodes, 'mul', [add(nodes, 'add', v.bufs, v.deps), makeConstant(0.5)], v.deps);
    switch (op) {
      case 'pair':
        return { bufs: [mixToMono(x), mixToMono(y)], deps: mergeDeps([x.deps, y.deps]) };
      case 'left':
        return { bufs: [x.bufs[0]], deps: x.deps };
      case 'right':
        return { bufs: [x.bufs[x.bufs.length - 1]], deps: x.deps };
      case 'swap':
        return { bufs: [...x.bufs].reverse(), deps: x.deps };
      case 'mono':
        return { bufs: [mixToMono(x)], deps: x.deps };
    }
    const deps = mergeDeps(args.map(a => a.deps));
    const key = makeName(op);
    const bufs: Buf[] = [];
    for (let c = 0; c < max(1, ...args.map(a => a.bufs.length)); c++)
      bufs.push(
        add(
          nodes,
          op,
          args.map(a => a.bufs[c % a.bufs.length]),
          deps,
          `${key}.${c}`,
        ),
      );
    return { bufs, deps };
  };

  const buildBody = (def: Body, env: Env, path: string, nodes: Wired[]): Signal => {
    if (!def.feeds) return build(def.body, env, makeNaming(path), nodes);
    const count = (env: Env): Widths => Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v.bufs.length]));
    const id: Loop = {};
    const selfs = Array.from(
      { length: measureBodyWidth(def, count(env), count(ambient)) },
      () => new Float64Array(BLOCK),
    );
    const own: Wired[] = [];
    const out = build(def.body, { ...env, self: { bufs: selfs, deps: new Set([id]) } }, makeNaming(path), own);
    const inside = own.filter(n => n.deps.has(id));
    // self に関わらない部品は輪の外へ出し、まとめて計算する
    nodes.push(...own.filter(n => !n.deps.has(id)));
    const deps = new Set([...inside.flatMap(n => [...n.deps]), ...out.deps]);
    deps.delete(id);
    // swap(self) のように結果が self の配線そのものだと、書き込みと読み出しが同じ場所になるので写しを取る
    const outs = out.bufs.map(from => {
      if (!selfs.includes(from)) return from;
      const to = new Float64Array(BLOCK);
      inside.push({
        deps: none,
        node: {
          run(a, z) {
            for (let i = a; i < z; i++) to[i] = from[i];
          },
        },
      });
      return to;
    });
    const node = makeLoop(
      inside.map(n => n.node),
      selfs,
      outs,
      host,
    );
    states.set(`${path}/self`, node);
    nodes.push({ node, deps });
    return { bufs: outs, deps };
  };

  const ambient: Env = { sr: { bufs: [makeConstant(sr)], deps: none }, pi: { bufs: [makeConstant(PI)], deps: none } };
  const env: Env = {};
  for (const [k, v] of Object.entries(inputs)) {
    env[k] = { bufs: Array.isArray(v) ? v : [v], deps: none };
    if (['freq', 'vel', 't', 'bar', 'beat', 'pos'].includes(k)) ambient[k] = env[k];
  }
  const nodes: Wired[] = [];
  const out = buildBody(expr, { ...ambient, ...env }, '', nodes);
  return { out: out.bufs[0], outR: out.bufs[1] ?? null, nodes: nodes.map(n => n.node), states };
}
