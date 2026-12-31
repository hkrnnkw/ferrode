// パターン = 「時間の範囲を渡すと、そこにある出来事を返す関数」。
// 1 サイクル = 1 小節。状態を持たないので、未来も過去も同じように調べられる。
//
// 出来事 { w, b, e, v, loc }
//   w   … 音の本来の長さ {b, e}。連続信号(sine など)は null
//   b,e … 問い合わせ範囲と重なった部分
//   v   … 値
//   loc … ソースコード上の位置の一覧 [[from, to], ...](光らせるために使う)

import { F, Fraction, min, max, ONE } from './fraction.js';

export class Pattern {
  /** @param {(b: Fraction, e: Fraction) => object[]} query @param {number} steps 最上位の歩数 */
  constructor(query, steps = 1) {
    this.query = query;
    this.steps = steps;
  }

  map(f) {
    return new Pattern((b, e) => this.query(b, e).map(ev => ({ ...ev, v: f(ev.v, ev) })), this.steps);
  }
  filter(f) {
    return new Pattern((b, e) => this.query(b, e).filter(f), this.steps);
  }

  /** 時刻 t に鳴っている出来事 */
  at(t) {
    return this.query(t, t);
  }

  /** 範囲内で「始まる」出来事だけ */
  onsets(b, e) {
    return this.query(b, e).filter(ev => ev.w && ev.w.b.eq(ev.b) && b.le(ev.w.b) && ev.w.b.lt(e));
  }
}

const mapTime = (ev, f) => ({ ...ev, w: ev.w && { b: f(ev.w.b), e: f(ev.w.e) }, b: f(ev.b), e: f(ev.e) });

/** 小節ごとに分けて問い合わせる */
function byCycle(query, steps) {
  return new Pattern((b, e) => {
    if (b.eq(e)) return query(b, e, b.floor());
    const out = [];
    while (b.lt(e)) {
      const c = b.floor();
      const stop = min(c.add(ONE), e);
      for (const ev of query(b, stop, c)) out.push(ev);
      b = stop;
    }
    return out;
  }, steps);
}

/** 0〜1 の決定的な乱数。同じ場所からは必ず同じ値が出る。仕上げの定数は hash-prospector(Chris Wellons, Unlicense)の prospector32 */
export function hash(x, seed = 0) {
  let h =
    Math.imul(Math.floor(x) | 0, 0x9e3779b1) ^
    Math.imul(Math.round((x - Math.floor(x)) * 1e6), 0x85ebca6b) ^
    Math.imul(seed + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export const silence = new Pattern(() => []);

export const pure = (v, loc) => byCycle((b, e, c) => [{ w: { b: c, e: c.add(ONE) }, b, e, v, loc: loc ? [loc] : [] }]);

export const signal = f => new Pattern((b, e) => [{ w: null, b, e, v: f((b.valueOf() + e.valueOf()) / 2), loc: [] }]);

export const stack = ps => new Pattern((b, e) => ps.flatMap(p => p.query(b, e)), Math.max(1, ...ps.map(p => p.steps)));

/** [[パターン, 重み], ...] を 1 小節に並べる */
export function seq(items) {
  let total = F(0);
  const spans = items.map(([p, w]) => {
    const s = total;
    total = total.add(F(w));
    return { p, s, w: F(w) };
  });
  if (!items.length) return silence;
  for (const s of spans) {
    s.s = s.s.div(total);
    s.w = s.w.div(total);
  }
  return byCycle((b, e, c) => {
    const out = [];
    for (const { p, s, w } of spans) {
      const from = c.add(s);
      const to = from.add(w);
      const bb = max(b, from);
      const ee = min(e, to);
      if (b.eq(e) ? !(from.le(b) && b.lt(to)) : !bb.lt(ee)) continue;
      const inn = t => c.add(t.sub(from).div(w));
      const back = t => from.add(t.sub(c).mul(w));
      for (const ev of p.query(inn(bb), inn(ee))) out.push(mapTime(ev, back));
    }
    return out;
  }, total.valueOf());
}

export function fast(k, p) {
  k = F(k);
  if (k.n <= 0) return silence;
  return new Pattern((b, e) => p.query(b.mul(k), e.mul(k)).map(ev => mapTime(ev, t => t.div(k))), p.steps);
}
export const slow = (k, p) => (F(k).n <= 0 ? silence : fast(ONE.div(F(k)), p));

/** 後ろへずらす */
export function shift(t, p) {
  t = F(t);
  return new Pattern((b, e) => p.query(b.sub(t), e.sub(t)).map(ev => mapTime(ev, x => x.add(t))), p.steps);
}

/** < a b c > : 1 小節に 1 つずつ */
export function alternate(items) {
  const p = seq(items);
  return new Pattern(slow(p.steps, p).query, 1);
}

/** { a b c } : 毎回ランダムに 1 つ */
export function pick(items, seed) {
  if (!items.length) return silence;
  return byCycle((b, e, c) => items[Math.floor(hash(c.valueOf(), seed) * items.length)].query(b, e));
}

export function rev(p) {
  return byCycle((b, e, c) => {
    const flip = t => c.add(c).add(ONE).sub(t);
    if (b.eq(e))
      return p
        .query(c, c.add(ONE))
        .map(ev => reflect(ev, flip))
        .filter(ev => (ev.w ? ev.w.b.le(b) && b.lt(ev.w.e) : true))
        .map(ev => ({ ...ev, b, e }));
    return p.query(flip(e), flip(b)).map(ev => reflect(ev, flip));
  }, p.steps);
}
const reflect = (ev, f) => ({ ...ev, w: ev.w && { b: f(ev.w.e), e: f(ev.w.b) }, b: f(ev.e), e: f(ev.b) });

/** n 小節ごとの最後の小節だけ別のパターンにする */
export const every = (n, p, q) =>
  byCycle((b, e, c) => {
    n = Math.max(1, Math.round(n));
    return ((c.n % n) + n) % n === n - 1 ? q.query(b, e) : p.query(b, e);
  }, p.steps);

/** 確率 x で残す */
export const prob = (x, p, seed) => p.filter(ev => hash((ev.w ? ev.w.b : ev.b).valueOf(), seed) < x);

/** 音を確率 x で二手に分ける。[選ばれなかった音, 選ばれた音]。x はパターンでもよい */
export function divide(x, p, seed) {
  const chosen = ev => {
    const t = ev.w ? ev.w.b : ev.b;
    return hash(t.valueOf(), seed) < (typeof x === 'number' ? x : (x.at(t)[0]?.v ?? 0));
  };
  return [p.filter(ev => !chosen(ev)), p.filter(chosen)];
}

/** 小節の中の位置 t が、どれくらい寄せたら入れ替わるか(0〜1)。拍の弱い所ほど先で、小節の頭は最後まで残る */
export function turn(t) {
  const x = t.sub(t.floor());
  const [from, to] = { 1: [0.9, 1], 2: [0.8, 0.95], 4: [0.6, 0.9], 8: [0.3, 0.75], 16: [0.05, 0.5] }[x.d] ?? [
    0.03, 0.35,
  ];
  return from + (to - from) * hash(x.valueOf(), 7);
}
/**
 * p から q へ、amount の割合だけ寄せる。位置ごとに、どちらの音を鳴らすかを決める。
 * p が弱い所だけ、q が強い所だけにあると、p が抜けきっても q がまだ入らない量がある。
 * その小節が無音にならないよう、q の音が入るまでは、p で最後に抜ける位置の音を残す
 */
export function toward(amount, p, q) {
  const start = ev => (ev.w ? ev.w.b : ev.b);
  const amountAt = t => (typeof amount === 'number' ? amount : (amount.at(t)[0]?.v ?? 0));
  const over = ev => {
    const t = start(ev);
    const a = amountAt(t);
    return a >= 1 || a > turn(t);
  };
  const cache = new Map();
  /** 小節 c に残しておく p の位置。残さなくてよければ null */
  const kept = c => {
    if (cache.has(c.n)) return cache.get(c.n);
    const end = c.add(ONE);
    let last = null;
    if (!p.query(c, end).some(ev => !over(ev)) && !q.query(c, end).some(over)) {
      for (const ev of p.onsets(c, end))
        if (amountAt(ev.w.b) < 1 && (!last || turn(ev.w.b) > turn(last))) last = ev.w.b;
    }
    if (cache.size > 64) cache.clear();
    cache.set(c.n, last);
    return last;
  };
  const stays = ev => !over(ev) || !!(ev.w && kept(ev.w.b.floor())?.eq(ev.w.b));
  return stack([p.filter(stays), q.filter(over)]);
}

/**
 * 音の数を増減する。amount は -1〜1。減らすときは拍の弱い音から抜き、どの小節にも 1 つは残す。
 * 増やすときは、空いている所へ直前の音を小さく打ち直す。どちらも小節ごとに順番が決まっているので、
 * 量を少しずつ動かせば、音も一つずつ出入りする。cut(値, 0〜1, 0〜1) と move(値, b, e) は、動く引数を長さに合わせる
 */
export function density(amount, p, cut, move) {
  const plans = new Map();
  const groups = c => {
    const m = new Map();
    for (const ev of p.onsets(c, c.add(ONE))) {
      const k = String(ev.w.b);
      if (!m.has(k)) m.set(k, { t: ev.w.b, evs: [] });
      m.get(k).evs.push(ev);
    }
    return [...m.values()].sort((a, b) => a.t.valueOf() - b.t.valueOf());
  };
  const plan = c => {
    const k = c.n;
    if (plans.has(k)) return plans.get(k);
    const a = Math.max(-1, Math.min(1, typeof amount === 'number' ? amount : (amount.at(c)[0]?.v ?? 0)));
    const own = groups(c);
    const out = { drop: new Set(), add: [] };
    if (a < 0)
      for (const g of [...own]
        .sort((x, y) => turn(x.t) - turn(y.t))
        .slice(0, Math.min(own.length - 1, Math.round(own.length * -a))))
        out.drop.add(String(g.t));
    if (a > 0) {
      const last = groups(c.sub(ONE)).at(-1);
      const grid = own.length >= 12 ? 32 : 16;
      const slots = [];
      for (let i = grid === 32 ? 1 : 0; i < grid; i += grid === 32 ? 2 : 1) {
        const t = c.add(F(i, grid));
        const from = own.filter(g => g.t.lt(t)).at(-1) ?? last;
        if (from && !own.some(g => Math.abs(g.t.valueOf() - t.valueOf()) < 0.6 / grid))
          slots.push({
            t,
            e: t.add(F(1, grid)),
            from,
            rank: hash(i / grid, 13) * 0.5 + (i % 2 ? 0.15 : i % 4 ? 0 : 0.3),
            vel: 0.5 + 0.25 * hash(i / grid, 17),
          });
      }
      out.add = slots
        .sort((x, y) => x.rank - y.rank)
        .slice(0, Math.round(slots.length * a * 0.8))
        .sort((x, y) => x.t.valueOf() - y.t.valueOf());
    }
    if (plans.size > 64) plans.clear();
    plans.set(k, out);
    return out;
  };
  return new Pattern((b, e) => {
    const out = [];
    for (const ev of p.query(b, e)) {
      if (!ev.w) {
        out.push(ev);
        continue;
      }
      const c = ev.w.b.floor();
      if (plan(c).drop.has(String(ev.w.b))) continue;
      let stop = null; // 打ち直す所で、鳴っている音を切る
      for (let k = c, i = 0; !stop && i < 5 && k.lt(ev.w.e); k = k.add(ONE), i++)
        stop = plan(k).add.find(g => ev.w.b.lt(g.t) && g.t.lt(ev.w.e))?.t ?? null;
      if (stop)
        out.push(...clip({ ...ev, v: cut(ev.v, F(0), stop.sub(ev.w.b).div(ev.w.e.sub(ev.w.b))) }, ev.w.b, stop, b, e));
      else out.push(ev);
    }
    for (let c = b.floor(); c.lt(e) || c.eq(b); c = c.add(ONE))
      for (const g of plan(c).add)
        for (const ev of g.from.evs)
          out.push(...clip({ ...ev, v: { ...move(ev.v, g.t, g.e), vel: (ev.v.vel ?? 1) * g.vel } }, g.t, g.e, b, e));
    return out;
  }, p.steps);
}

/**
 * 長さ [wb,we] の出来事のうち、断片 [b,e] と重なる部分を返す。
 * 複数の小節にまたがる音は断片に分かれて届くので、断片ごとに切り取れば重複しない。
 */
const clip = (ev, wb, we, b, e) => {
  if (b.eq(e) ? !(wb.le(b) && b.lt(we)) : !(wb.lt(e) && b.lt(we))) return [];
  return [{ ...ev, w: { b: wb, e: we }, b: max(wb, b), e: min(we, e) }];
};

/** 各音を n 回に刻む */
export const ply = (n, p) => {
  n = Math.max(1, Math.round(n));
  return new Pattern(
    (b, e) =>
      p.query(b, e).flatMap(ev => {
        if (!ev.w) return [];
        const d = ev.w.e.sub(ev.w.b).div(F(n));
        return Array.from({ length: n }, (_, i) => ev.w.b.add(d.mul(F(i)))).flatMap(s =>
          clip(ev, s, s.add(d), ev.b, ev.e),
        );
      }),
    p.steps,
  );
};

/**
 * 小節を n 等分し、order に書いた番号の断片を順に鳴らす。
 * 断片が短い場所に置かれたら、その分だけ速く鳴らす(連打になる)。
 * 切れ目をまたぐ音は、元の順のまま並んでいる所ではつながったまま鳴り、並びが変わった所で切れて鳴り直す。
 * cut(v, f, t) は、元の音の割合 f から t までを切り取った値を返す
 */
export function chop(n, order, p, cut = v => v) {
  n = Math.max(1, Math.min(64, Math.round(n)));
  const size = ONE.div(F(n));
  const cache = new Map();
  /** 小節 c にかかる枠。{ b, e: 枠の時刻, s: 元の断片の始まり, k: 番号, loc } */
  const slots = c => {
    const key = c.valueOf();
    if (!cache.has(key)) {
      if (cache.size > 64) cache.clear();
      cache.set(
        key,
        order
          .query(c, c.add(ONE))
          .filter(o => o.w && typeof o.v === 'number')
          .map(o => {
            const k = ((Math.round(o.v) % n) + n) % n;
            return {
              b: o.w.b,
              e: o.w.e,
              from: o.b,
              to: o.e,
              s: o.w.b.floor().add(size.mul(F(k))),
              len: o.w.e.sub(o.w.b),
              loc: o.loc,
            };
          }),
      );
    }
    return cache.get(key);
  };
  const joins = (x, y) => x.e.eq(y.b) && x.len.eq(y.len) && x.s.add(size).eq(y.s);
  const next = x => slots(x.e.floor()).find(y => joins(x, y));
  const prev = x => slots(x.b.sub(size.div(F(64))).floor()).find(y => joins(y, x));
  return byCycle(
    (b, e, c) =>
      slots(c).flatMap(o => {
        const from = max(b, o.from);
        const to = min(e, o.to);
        if (b.eq(e) ? !(o.from.le(b) && b.lt(o.to)) : !from.lt(to)) return [];
        const rate = o.len.div(size);
        const there = t => o.s.add(t.sub(o.b).div(rate));
        const here = t => o.b.add(t.sub(o.s).mul(rate));
        return p.query(there(from), there(to)).map(ev => {
          if (!ev.w) return { ...mapTime(ev, here), loc: [...ev.loc, ...o.loc] };
          let first = o;
          let last = o;
          for (let i = 0, q; i < 2048 && ev.w.b.lt(first.s) && (q = prev(first)); i++) first = q;
          for (let i = 0, q; i < 2048 && last.s.add(size).lt(ev.w.e) && (q = next(last)); i++) last = q;
          const s = max(ev.w.b, first.s);
          const t = min(ev.w.e, last.s.add(size));
          const whole = ev.w.e.sub(ev.w.b);
          const at = x => x.sub(ev.w.b).div(whole);
          return {
            ...mapTime({ ...ev, w: { b: s, e: t } }, here),
            v: cut(ev.v, at(s), at(t)),
            loc: [...ev.loc, ...o.loc],
          };
        });
      }),
    p.steps,
  );
}

/** 1/div 刻みの裏拍を amount だけ遅らせる */
export function swing(amount, div, p) {
  div = Math.max(1, Math.round(div));
  const late = F(Math.min(0.9, Math.max(0, amount))).div(F(div));
  const odd = ev => ev.w && Math.floor(ev.w.b.valueOf() * div + 1e-9) % 2 !== 0;
  return stack([p.filter(ev => !odd(ev)), shift(late, p.filter(odd))]);
}

/** リズムは beat から、値は p から */
export const structure = (beat, p, merge) =>
  new Pattern(
    (b, e) =>
      beat
        .query(b, e)
        .flatMap(h => (h.w ? p.at(h.w.b).map(ev => ({ ...h, v: merge(ev.v, h.v), loc: [...ev.loc, ...h.loc] })) : [])),
    beat.steps,
  );

/** m が真の間だけ通す */
export const mask = (m, p, truthy) => p.filter(ev => m.at(ev.w ? ev.w.b : ev.b).some(x => truthy(x.v)));

/** 同時に鳴る音を順番に鳴らす。rate = 1 小節あたりの音数(0 なら和音を等分) */
export function arp(mode, rate, p, pitch) {
  return new Pattern((b, e) => {
    const groups = new Map();
    for (const ev of p.query(b, e)) {
      if (!ev.w) continue;
      const k = `${ev.w.b}-${ev.w.e}-${ev.b}-${ev.e}`;
      groups.get(k)?.push(ev) ?? groups.set(k, [ev]);
    }
    const out = [];
    for (const evs of groups.values()) {
      evs.sort((x, y) => pitch(x.v) - pitch(y.v));
      let order = evs;
      if (mode === 'down') order = [...evs].reverse();
      if (mode === 'updown') order = [...evs, ...evs.slice(1, -1).reverse()];
      const {
        w: { b: s, e: t },
        b: fb,
        e: fe,
      } = evs[0];
      const d = rate > 0 ? ONE.div(F(rate)) : t.sub(s).div(F(order.length));
      const n = Math.ceil(t.sub(s).div(d).valueOf() - 1e-9);
      for (let i = 0; i < n; i++) {
        const from = s.add(d.mul(F(i)));
        const j = mode === 'random' ? Math.floor(hash(from.valueOf(), 77) * order.length) : i % order.length;
        out.push(...clip(order[j], from, min(from.add(d), t), fb, fe));
      }
    }
    return out;
  }, p.steps);
}

/** Bjorklund のアルゴリズム。n 歩に k 個をできるだけ均等に置く */
export function euclid(k, n, rot = 0) {
  n = Math.max(1, Math.round(n));
  k = Math.max(0, Math.min(n, Math.round(k)));
  let a = Array.from({ length: k }, () => [1]);
  let z = Array.from({ length: n - k }, () => [0]);
  while (Math.min(a.length, z.length) > 1 || (a.length && z.length > 1)) {
    const m = Math.min(a.length, z.length);
    const rest = a.length > m ? a.slice(m) : z.slice(m);
    a = a.slice(0, m).map((x, i) => [...x, ...z[i]]);
    z = rest;
  }
  const flat = [...a, ...z].flat();
  return flat.map((_, i) => flat[(((i + rot) % n) + n) % n]);
}

/** 引数もパターンにできる変換。小節の頭で引数を調べて、その小節に適用する */
export function perCycle(args, make) {
  if (args.every(a => typeof a === 'number')) return make(...args);
  const cache = new Map();
  return byCycle((b, e, c) => {
    const vals = args.map(a => (typeof a === 'number' ? a : a.at(c)[0]?.v));
    if (vals.some(v => typeof v !== 'number')) return [];
    const key = vals.join();
    if (!cache.has(key)) {
      if (cache.size > 64) cache.clear();
      cache.set(key, make(...vals));
    }
    return cache.get(key).query(b, e);
  });
}

/**
 * 区間 [b,e] での値。ずっと同じなら数値、途中で動くなら等間隔の値の列を返す。
 * これにより「音が鳴っている間もパラメータが動き続ける」が実現する。
 */
export function curve(p, b, e) {
  const evs = p.query(b, e);
  if (!evs.length) return undefined;
  const one = evs.length === 1 && evs[0];
  if (one && one.w && one.b.le(b) && e.le(one.e)) return one.v;
  const len = e.sub(b);
  const n = Math.min(128, Math.max(2, Math.ceil(len.valueOf() * 64)));
  const out = [];
  let last = evs[0].v;
  for (let i = 0; i < n; i++) {
    const v = p.at(b.add(len.mul(F(i, n))))[0]?.v;
    out.push((last = v ?? last));
  }
  return out.every(v => v === out[0]) ? out[0] : out;
}
