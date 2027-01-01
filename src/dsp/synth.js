// 音色の部品。synth の式の関数 1 つが、ここの部品 1 つに対応する。
// 各部品は 128 サンプルの区間を run(a, b) でまとめて計算する。
// ただし self を通る輪の中だけは、1 サンプルずつ run(i, i + 1) で回す(下の instantiate)。
// そのため部品は「a が音の先頭」と仮定せず、経過時間は voice.base + i で求める。

export const BLOCK = 128;
const TAU = Math.PI * 2;
const { sin, tan, tanh, abs, exp, min, max, floor, pow, PI } = Math;

/** 段差を滑らかにして折り返し雑音を抑える(polyBLEP) */
const blep = (p, d) => {
  if (p < d) {
    p /= d;
    return p + p - p * p - 1;
  }
  if (p > 1 - d) {
    p = (p - 1) / d;
    return p * p + p + p + 1;
  }
  return 0;
};

/** TPT 状態変数フィルター。cutoff を速く動かしても安定する。式は Andrew Simper(Cytomic)が公開したもの */
export class SVF {
  constructor(sr) {
    this.sr = sr;
    this.reset();
  }
  reset() {
    this.s1 = this.s2 = 0;
    this.cut = -1;
    this.res = -1;
  }
  set(cut, res) {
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
  tick(x, mode) {
    const v3 = x - this.s2;
    const v1 = this.a1 * this.s1 + this.a2 * v3;
    const v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
    this.s1 = 2 * v1 - this.s1;
    this.s2 = 2 * v2 - this.s2;
    return mode === 0 ? v2 : mode === 1 ? v1 * this.k : x - this.k * v1 - v2;
  }
}

const osc =
  shape =>
  (o, [f, w], sr) => {
    let p = 0;
    return {
      reset() {
        p = 0;
      },
      save: () => p,
      load(v) {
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
const pulse = (p, d, w) => {
  let q = p + 1 - w;
  if (q >= 1) q -= 1;
  return (p < w ? 1 : -1) + blep(p, d) - blep(q, d) - (2 * w - 1);
};

const each =
  f =>
  (o, [x, y, z]) => ({
    run(a, b) {
      for (let i = a; i < b; i++) o[i] = f(x[i], y ? y[i] : 0, z ? z[i] : 0);
    },
  });

const filter =
  mode =>
  (o, [x, c, q], sr) => {
    const f = new SVF(sr);
    return {
      reset() {
        f.reset();
      },
      save: () => [f.s1, f.s2],
      load([x1, x2]) {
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

// よく使う演算は専用のループにする(関数を渡す each は最適化されにくく、数倍遅い)
const mul = (o, [x, y]) => ({
  run(a, b) {
    for (let i = a; i < b; i++) o[i] = x[i] * y[i];
  },
});
const add = (o, [x, y]) => ({
  run(a, b) {
    for (let i = a; i < b; i++) o[i] = x[i] + y[i];
  },
});
const sub = (o, [x, y]) => ({
  run(a, b) {
    for (let i = a; i < b; i++) o[i] = x[i] - y[i];
  },
});

/** exp(-k * n / len) を n から始めて b-a 個。exp は区間に 1 回だけ計算する */
const fall = (o, a, b, n, len, k, scale, base) => {
  const r = exp(-k / len);
  let v = exp((-k * n) / len) * scale;
  for (let i = a; i < b; i++) {
    o[i] = base + v;
    v *= r;
  }
};

const R = 6.9; // exp(-6.9) ≒ -60dB

/**
 * params: [名前, 初期値]。初期値がなければ必須。
 * note: 発音の瞬間を基準に動くので fx では使えない。wire: 音を計算せず、左右の配線だけを変える。
 * 記憶を持つ部品の save / load は、演奏中に fx を書き換えたときの引き継ぎに使う。
 */
export const FUNCS = {
  sin: {
    params: [['freq'], ['phase', 0]],
    make: (o, [f, m], sr) => {
      let p = 0;
      return {
        reset() {
          p = 0;
        },
        save: () => p,
        load(v) {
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
  },
  saw: { params: [['freq']], make: osc((p, d) => 2 * p - 1 - blep(p, d)) },
  tri: { params: [['freq']], make: osc(p => 1 - 4 * abs(p - 0.5)) },
  sqr: { params: [['freq']], make: osc((p, d) => pulse(p, d, 0.5)) },
  pulse: { params: [['freq'], ['width', 0.5]], make: osc((p, d, w) => pulse(p, d, min(0.98, max(0.02, w)))) },
  super: {
    params: [['freq'], ['detune', 0.3]],
    make: (o, [f, det], sr) => {
      // ずれの比は Adam Szabo, How to Emulate the Super Saw の測定値を丸めたもの
      const off = [0, -0.11, 0.11, -0.063, 0.063, -0.02, 0.02];
      const p = new Float64Array(7);
      return {
        reset() {
          for (let k = 0; k < 7; k++) p[k] = (k * 0.381966) % 1;
        },
        save: () => p,
        load(v) {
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
  },
  noise: {
    params: [],
    make: o => {
      let s = 1;
      return {
        reset(seed) {
          s = seed || 1;
        },
        save: () => s,
        load(v) {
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
  },
  sh: {
    params: [['rate']],
    make: (o, [r], sr) => {
      let p = 1;
      let v = 0;
      let s = 1;
      return {
        reset(seed) {
          p = 1;
          s = seed || 1;
        },
        save: () => [p, v, s],
        load(x) {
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
  },
  string: {
    note: true,
    params: [['freq'], ['bright', 0.5], ['time', 2]],
    make: (o, [f, br, tm], sr) => {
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
        tail: i => ({ abs: tm[i] }),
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
  },

  // 記憶。self と組み合わせてフィルターや弦を作る
  mem: {
    params: [['in']],
    make: (o, [x]) => {
      let z = 0;
      return {
        reset() {
          z = 0;
        },
        save: () => z,
        load(v) {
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
  },
  delay: {
    params: [['in'], ['time'], ['max', 1]],
    constant: ['max'], // バッファの大きさは音が鳴る前に決まっていなければならない
    make: (o, [x, tm, mx], sr) => {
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
        load(old) {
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
  },

  lpf: { params: [['in'], ['cut'], ['res', 0]], make: filter(0) },
  bpf: { params: [['in'], ['cut'], ['res', 0]], make: filter(1) },
  hpf: { params: [['in'], ['cut'], ['res', 0]], make: filter(2) },

  adsr: {
    note: true,
    params: [
      ['a', 0.01],
      ['d', 0.1],
      ['s', 0.7],
      ['r', 0.1],
    ],
    make: (o, [A, D, S, Rl], sr, voice) => {
      let v = 0;
      let rel = -1;
      return {
        reset() {
          v = 0;
          rel = -1;
        },
        tail: i => ({ gate: Rl[i] }),
        run(a, b) {
          const at = max(1, A[a] * sr);
          const n0 = voice.base;
          let i = a;
          for (; i < b && n0 + i < at && n0 + i < voice.gate; i++) o[i] = v = (n0 + i) / at;
          const e = min(b, max(i, voice.gate - n0));
          if (i < e) {
            fall(o, i, e, n0 + i - at, max(1, D[a] * sr), R, 1 - S[a], S[a]);
            v = o[e - 1];
          }
          if (e < b) {
            if (rel < 0) rel = v;
            fall(o, e, b, n0 + e - voice.gate, max(1, Rl[a] * sr), R, rel, 0);
          }
        },
      };
    },
  },
  perc: {
    note: true,
    params: [
      ['a', 0.001],
      ['d', 0.3],
    ],
    make: (o, [A, D], sr, voice) => ({
      tail: i => ({ abs: A[i] + D[i] }),
      run(a, b) {
        const at = max(1, A[a] * sr);
        const n0 = voice.base;
        let i = a;
        for (; i < b && n0 + i < at; i++) o[i] = (n0 + i) / at;
        if (i < b) fall(o, i, b, n0 + i - at, max(1, D[a] * sr), R, 1, 0);
      },
    }),
  },
  decay: {
    note: true,
    params: [['time', 0.2]],
    make: (o, [D], sr, voice) => ({
      tail: i => ({ abs: D[i] }),
      run(a, b) {
        fall(o, a, b, voice.base + a, max(1, D[a] * sr), R, 1, 0);
      },
    }),
  },
  ramp: {
    note: true,
    params: [['from'], ['to'], ['time', 0.1]],
    make: (o, [x, y, T], sr, voice) => ({
      run(a, b) {
        fall(o, a, b, voice.base + a, max(1, T[a] * sr), 5, x[a] - y[a], y[a]);
      },
    }),
  },

  amp: { params: [['in'], ['level']], make: mul },
  drive: {
    params: [['in'], ['amount', 2]],
    make: (o, [x, k]) => ({
      run(a, b) {
        const g = max(0.01, k[a]);
        const n = 1 / tanh(max(0.5, g));
        for (let i = a; i < b; i++) o[i] = tanh(x[i] * g) * n;
      },
    }),
  },
  tanh: { params: [['in']], make: each(x => tanh(x)) },
  fold: { params: [['in'], ['amount', 2]], make: each((x, k) => sin((x * k * PI) / 2)) },
  crush: {
    params: [['in'], ['bits', 6]],
    make: each((x, b) => {
      const q = pow(2, b - 1);
      return Math.round(x * q) / q;
    }),
  },
  mix: { params: [['a'], ['b'], ['balance', 0.5]], make: each((x, y, k) => x * (1 - k) + y * k) },
  abs: { params: [['in']], make: each(x => abs(x)) },
  min: { params: [['a'], ['b']], make: each((x, y) => min(x, y)) },
  max: { params: [['a'], ['b']], make: each((x, y) => max(x, y)) },
  pair: { wire: true, params: [['left'], ['right']] },
  left: { wire: true, params: [['in']] },
  right: { wire: true, params: [['in']] },
  swap: { wire: true, params: [['in']] },
  mono: { wire: true, params: [['in']] },
  pow: { params: [['a'], ['b']], make: each((x, y) => pow(max(0, x), y)) },
  exp: { params: [['in']], make: each(x => exp(min(80, x))) },
  tan: { params: [['in']], make: each(x => tan(x)) },
  frac: { params: [['in']], make: each(x => x - floor(x)) },
  floor: { params: [['in']], make: each(x => floor(x)) },
};

const OPS = {
  add,
  sub,
  mul,
  div: each((x, y) => (abs(y) < 1e-9 ? 0 : x / y)),
  lt: each((x, y) => (x < y ? 1 : 0)),
  gt: each((x, y) => (x > y ? 1 : 0)),
};

const LIMIT = 1e9; // self がこれを超えたら発散とみなす

/** 部品ごとに違う乱数の種。同じ種だと pair(noise, noise) が左右で同じ音になる */
export const seedAt = (seed, k) => (Math.imul(seed ^ (k + 1), 0x9e3779b1) ^ (seed >>> 13)) | 0 || 1;

/**
 * self を通る輪。中の部品を 1 サンプルずつ順に回し、出力を次のサンプルの self に渡す。
 * ブロック単位で回すと self が 128 サンプル遅れ、高い音の弦やフィルターを作れない。
 * selfs と outs は、左右があれば 2 本ずつになる。
 */
function loop(inside, selfs, outs, voice) {
  const last = selfs.map(() => 0);
  const wide = selfs.length > 1;
  const [s0, s1] = selfs;
  const [o0, o1] = outs;
  const check = (o, i) => {
    const v = o[i];
    if (v < LIMIT && v > -LIMIT) return v > 1e-30 || v < -1e-30 ? v : 0;
    o[i] = 0;
    voice.broken = true; // NaN もここに来る
    return 0;
  };
  return {
    reset(seed) {
      last.fill(0);
      inside.forEach((n, k) => n.reset?.(seedAt(seed, k)));
    },
    save: () => last,
    load(v) {
      for (let c = 0; c < last.length; c++) last[c] = v[c % v.length];
    },
    tail(i) {
      const t = { abs: 0, gate: 0 };
      for (const n of inside) {
        const x = n.tail?.(i);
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

/** 式の結果が 1 本(モノラル)か 2 本(左右)か。env は名前ごとの本数 */
function widthOf(e, env, ambient) {
  const w = x => widthOf(x, env, ambient);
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
      const inner = { ...env };
      for (const b of e.binds) inner[b.name] = widthOf(b.expr, inner, ambient);
      return widthOf(e.body, inner, ambient);
    }
    case 'user': {
      const inner = { ...ambient };
      e.params.forEach((p, i) => {
        inner[p] = w(e.args[i]);
      });
      return bodyWidth(e, inner, ambient);
    }
    default:
      return max(1, ...e.args.map(w));
  }
}
/** self の本数は結果の本数と同じ。まず 1 本と仮定して調べる */
const bodyWidth = (def, env, ambient) => widthOf(def.body, { ...env, self: 1 }, ambient);

/**
 * 音色や fx { feeds, body } を部品の列に組み立てる。feeds は self を使うかどうか。
 * inputs は名前ごとのバッファで、左右があるものは [左, 右]。
 *
 * - 関数の呼び出しはその場に展開するので、同じ関数でも呼び出した箇所ごとに別の状態を持つ
 * - 引数に左右があれば、部品を左右ぶん作る
 * - 部品には「hall/comb#1/delay#0」のような名前を付ける。書き換えた後も同じ名前の部品へ記憶を引き継ぐ
 */
export function instantiate(expr, sr, voice, inputs) {
  let nodes = []; // { node, deps }。deps はその部品が依存している self の集合
  const states = new Map();
  const none = new Set();
  const union = list => {
    const live = list.filter(d => d.size);
    return live.length < 2 ? (live[0] ?? none) : new Set(live.flatMap(d => [...d]));
  };
  const naming = path => {
    const seen = {};
    return name => `${path}/${name}#${(seen[name] = (seen[name] ?? -1) + 1)}`;
  };
  const add = (op, args, deps, key) => {
    const buf = new Float64Array(BLOCK);
    const node = (OPS[op] ?? FUNCS[op].make)(buf, args, sr, voice);
    if (node.save) states.set(key, node);
    nodes.push({ node, deps });
    return buf;
  };
  const constant = v => new Float64Array(BLOCK).fill(v);

  const build = (e, env, name) => {
    switch (e.op) {
      case 'num':
        return { bufs: [constant(e.v)], deps: none };
      case 'var':
        return env[e.v];
      case 'let': {
        const inner = { ...env };
        for (const b of e.binds) inner[b.name] = build(b.expr, inner, name);
        return build(e.body, inner, name);
      }
      case 'user': {
        const inner = { ...ambient };
        const path = name(e.name);
        e.params.forEach((p, i) => {
          inner[p] = build(e.args[i], env, name);
        });
        return body(e, inner, path);
      }
    }
    const args = e.args.map(a => build(a, env, name));
    const [x, y] = args;
    const mono = v =>
      v.bufs.length === 1 ? v.bufs[0] : add('mul', [add('add', v.bufs, v.deps), constant(0.5)], v.deps);
    switch (e.op) {
      case 'pair':
        return { bufs: [mono(x), mono(y)], deps: union([x.deps, y.deps]) };
      case 'left':
        return { bufs: [x.bufs[0]], deps: x.deps };
      case 'right':
        return { bufs: [x.bufs[x.bufs.length - 1]], deps: x.deps };
      case 'swap':
        return { bufs: [...x.bufs].reverse(), deps: x.deps };
      case 'mono':
        return { bufs: [mono(x)], deps: x.deps };
    }
    const deps = union(args.map(a => a.deps));
    const key = name(e.op);
    const bufs = [];
    for (let c = 0; c < max(1, ...args.map(a => a.bufs.length)); c++)
      bufs.push(
        add(
          e.op,
          args.map(a => a.bufs[c % a.bufs.length]),
          deps,
          `${key}.${c}`,
        ),
      );
    return { bufs, deps };
  };

  const body = (def, env, path) => {
    if (!def.feeds) return build(def.body, env, naming(path));
    const count = env => Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v.bufs.length]));
    const id = {};
    const outer = nodes;
    const selfs = Array.from({ length: bodyWidth(def, count(env), count(ambient)) }, () => new Float64Array(BLOCK));
    nodes = [];
    const out = build(def.body, { ...env, self: { bufs: selfs, deps: new Set([id]) } }, naming(path));
    const inside = nodes.filter(n => n.deps.has(id));
    // self に関わらない部品は輪の外へ出し、まとめて計算する
    outer.push(...nodes.filter(n => !n.deps.has(id)));
    nodes = outer;
    const deps = new Set([...inside.flatMap(n => [...n.deps]), ...out.deps]);
    deps.delete(id);
    // swap(self) のように結果が self の配線そのものだと、書き込みと読み出しが同じ場所になるので写しを取る
    const outs = out.bufs.map(b => (selfs.includes(b) ? null : b));
    outs.forEach((b, c) => {
      if (!b) {
        outs[c] = new Float64Array(BLOCK);
        const from = out.bufs[c];
        const to = outs[c];
        inside.push({
          node: {
            run(a, z) {
              for (let i = a; i < z; i++) to[i] = from[i];
            },
          },
        });
      }
    });
    const node = loop(
      inside.map(n => n.node),
      selfs,
      outs,
      voice,
    );
    states.set(`${path}/self`, node);
    nodes.push({ node, deps });
    return { bufs: outs, deps };
  };

  const ambient = { sr: { bufs: [constant(sr)], deps: none }, pi: { bufs: [constant(PI)], deps: none } };
  const env = {};
  for (const [k, v] of Object.entries(inputs)) {
    env[k] = { bufs: Array.isArray(v) ? v : [v], deps: none };
    if (['freq', 'vel', 't', 'bar', 'beat', 'pos'].includes(k)) ambient[k] = env[k];
  }
  const out = body(expr, { ...ambient, ...env }, '');
  return { out: out.bufs[0], outR: out.bufs[1] ?? null, nodes: nodes.map(n => n.node), states };
}
