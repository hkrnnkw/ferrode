// パターン = 「時間の範囲を渡すと、そこにある出来事を返す関数」。
// 1 サイクル = 1 小節。状態を持たないので、未来も過去も同じように調べられる。
//
import { F, Fraction, min, max, ONE, ZERO } from './fraction.ts';
import { meter } from './meter.ts';

/** 時間の範囲 */
export interface Span {
  b: Fraction;
  e: Fraction;
}
/** ソースコード上の位置 [from, to] */
export type Loc = [from: number, to: number];

/** 出来事 */
export interface Ev<T> {
  /** 音の本来の長さ。連続信号(sine など)は null */
  w: Span | null;
  /** b と e は、問い合わせ範囲と重なった部分 */
  b: Fraction;
  e: Fraction;
  v: T;
  /** 光らせるために使う */
  loc: Loc[];
}
/** 始まりと終わりのある出来事 */
export type Note<T> = Ev<T> & { w: Span };

type Query<T> = (b: Fraction, e: Fraction) => Ev<T>[];
/** 数のまま渡しても、パターンで渡してもよい引数 */
export type Amount = number | Pattern<number>;

export class Pattern<T> {
  readonly query: Query<T>;
  /** 最上位の歩数 */
  readonly steps: number;
  constructor(query: Query<T>, steps = 1) {
    this.query = (b, e) => {
      const evs = query(b, e);
      meter.spend(1 + evs.length); // どの変換も、受け取った音を一つずつ写す
      return evs;
    };
    this.steps = steps;
  }

  map<U>(f: (v: T, ev: Ev<T>) => U): Pattern<U> {
    return new Pattern((b, e) => this.query(b, e).map(ev => ({ ...ev, v: f(ev.v, ev) })), this.steps);
  }
  filter(f: (ev: Ev<T>) => boolean): Pattern<T> {
    return new Pattern((b, e) => this.query(b, e).filter(f), this.steps);
  }

  /** 時刻 t に鳴っている出来事 */
  queryAt(t: Fraction): Ev<T>[] {
    return this.query(t, t);
  }

  /** 範囲内で「始まる」出来事だけ */
  queryOnsets(b: Fraction, e: Fraction): Note<T>[] {
    return this.query(b, e).filter((ev): ev is Note<T> => !!ev.w && ev.w.b.eq(ev.b) && b.le(ev.w.b) && ev.w.b.lt(e));
  }
}

type Move = (t: Fraction) => Fraction;
const mapTime = <E extends Ev<unknown>>(ev: E, f: Move): E => ({
  ...ev,
  w: ev.w && { b: f(ev.w.b), e: f(ev.w.e) },
  b: f(ev.b),
  e: f(ev.e),
});

/** 小節ごとに分けて問い合わせる */
function makeByCycle<T>(query: (b: Fraction, e: Fraction, c: Fraction) => Ev<T>[], steps?: number): Pattern<T> {
  return new Pattern((b, e) => {
    if (b.eq(e)) return query(b, e, b.floor());
    const out: Ev<T>[] = [];
    for (let c = b.floor(); c.lt(e); c = c.add(ONE)) {
      meter.spend();
      for (const ev of query(max(b, c), min(c.add(ONE), e), c)) out.push(ev);
    }
    return out;
  }, steps);
}

/** 0〜1 の決定的な乱数。同じ場所からは必ず同じ値が出る。仕上げの定数は hash-prospector(Chris Wellons, Unlicense)の prospector32 */
export function hash(x: number, seed = 0): number {
  const h =
    Math.imul(Math.floor(x) | 0, 0x9e3779b1) ^
    Math.imul(Math.round((x - Math.floor(x)) * 1e6), 0x85ebca6b) ^
    Math.imul(seed + 1, 0xc2b2ae35);
  const i = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  const j = Math.imul(i ^ (i >>> 12), 0x297a2d39);
  return ((j ^ (j >>> 15)) >>> 0) / 4294967296;
}

export const silence = new Pattern<never>(() => []);

export const makePure = <T>(v: T, loc?: Loc): Pattern<T> =>
  makeByCycle((b, e, c) => [{ w: { b: c, e: c.add(ONE) }, b, e, v, loc: loc ? [loc] : [] }]);

export const makeSignal = <T>(f: (t: number) => T): Pattern<T> =>
  new Pattern((b, e) => [{ w: null, b, e, v: f((b.valueOf() + e.valueOf()) / 2), loc: [] }]);

export const stack = <T>(ps: Pattern<T>[]): Pattern<T> =>
  new Pattern(
    (b, e) => ps.flatMap(p => p.query(b, e)),
    ps.reduce((n, p) => Math.max(n, p.steps), 1),
  );

/** [[パターン, 重み], ...] を 1 小節に並べる */
export function makeSequence<T>(items: [Pattern<T>, number][]): Pattern<T> {
  if (!items.length) return silence;
  /** 始まりの位置。最後は全体の長さ */
  const at = [ZERO];
  for (const [, w] of items) at.push(at[at.length - 1].add(F(w)));
  const total = at[items.length];
  const spans = items.map(([p, w], i) => ({ p, s: at[i].div(total), w: F(w).div(total) }));
  return makeByCycle((b, e, c) => {
    const out: Ev<T>[] = [];
    meter.spend(spans.length / 8); // 重ならないものを飛ばすだけなら軽い
    for (const { p, s, w } of spans) {
      const from = c.add(s);
      const to = from.add(w);
      const bb = max(b, from);
      const ee = min(e, to);
      if (b.eq(e) ? !(from.le(b) && b.lt(to)) : !bb.lt(ee)) continue;
      const moveIn: Move = t => c.add(t.sub(from).div(w));
      const moveBack: Move = t => from.add(t.sub(c).mul(w));
      for (const ev of p.query(moveIn(bb), moveIn(ee))) out.push(mapTime(ev, moveBack));
    }
    return out;
  }, total.valueOf());
}

export function speedUp<T>(n: number | Fraction, p: Pattern<T>): Pattern<T> {
  const k = F(n);
  if (k.n <= 0) return silence;
  return new Pattern((b, e) => p.query(b.mul(k), e.mul(k)).map(ev => mapTime(ev, t => t.div(k))), p.steps);
}
export const slowDown = <T>(k: number | Fraction, p: Pattern<T>): Pattern<T> =>
  F(k).n <= 0 ? silence : speedUp(ONE.div(F(k)), p);

/** 後ろへずらす */
export function shift<T>(by: number | Fraction, p: Pattern<T>): Pattern<T> {
  const t = F(by);
  return new Pattern((b, e) => p.query(b.sub(t), e.sub(t)).map(ev => mapTime(ev, x => x.add(t))), p.steps);
}

/** < a b c > : 1 小節に 1 つずつ */
export function alternate<T>(items: [Pattern<T>, number][]): Pattern<T> {
  const p = makeSequence(items);
  return new Pattern(slowDown(p.steps, p).query, 1);
}

/** { a b c } : 毎回ランダムに 1 つ */
export function pick<T>(items: Pattern<T>[], seed: number): Pattern<T> {
  if (!items.length) return silence;
  return makeByCycle((b, e, c) => items[Math.floor(hash(c.valueOf(), seed) * items.length)].query(b, e));
}

export function reverse<T>(p: Pattern<T>): Pattern<T> {
  return makeByCycle((b, e, c) => {
    const flip: Move = t => c.add(c).add(ONE).sub(t);
    if (b.eq(e))
      return p
        .query(c, c.add(ONE))
        .map(ev => reflect(ev, flip))
        .filter(ev => (ev.w ? ev.w.b.le(b) && b.lt(ev.w.e) : true))
        .map(ev => ({ ...ev, b, e }));
    return p.query(flip(e), flip(b)).map(ev => reflect(ev, flip));
  }, p.steps);
}
const reflect = <T>(ev: Ev<T>, f: Move): Ev<T> => ({
  ...ev,
  w: ev.w && { b: f(ev.w.e), e: f(ev.w.b) },
  b: f(ev.e),
  e: f(ev.b),
});

/** bars 小節ごとの最後の小節だけ別のパターンにする */
export const applyEvery = <T>(bars: number, p: Pattern<T>, q: Pattern<T>): Pattern<T> => {
  const n = Math.max(1, Math.round(bars));
  return makeByCycle((b, e, c) => (((c.n % n) + n) % n === n - 1 ? q : p).query(b, e), p.steps);
};

/** 確率 x で残す */
export const applyProb = <T>(x: number, p: Pattern<T>, seed: number): Pattern<T> =>
  p.filter(ev => hash((ev.w ? ev.w.b : ev.b).valueOf(), seed) < x);

/** 音を確率 x で二手に分ける。[選ばれなかった音, 選ばれた音]。x はパターンでもよい */
export function divide<T>(x: Amount, p: Pattern<T>, seed: number): [Pattern<T>, Pattern<T>] {
  const isChosen = (ev: Ev<T>) => {
    const t = ev.w ? ev.w.b : ev.b;
    return hash(t.valueOf(), seed) < (typeof x === 'number' ? x : (x.queryAt(t)[0]?.v ?? 0));
  };
  return [p.filter(ev => !isChosen(ev)), p.filter(isChosen)];
}

const TURNS: Record<number, [number, number]> = {
  1: [0.9, 1],
  2: [0.8, 0.95],
  4: [0.6, 0.9],
  8: [0.3, 0.75],
  16: [0.05, 0.5],
};
/** 小節の中の位置 t が、どれくらい寄せたら入れ替わるか(0〜1)。拍の弱い所ほど先で、小節の頭は最後まで残る */
export function turn(t: Fraction): number {
  const x = t.sub(t.floor());
  const [from, to] = TURNS[x.d] ?? [0.03, 0.35];
  return from + (to - from) * hash(x.valueOf(), 7);
}
/**
 * p から q へ、amount の割合だけ寄せる。位置ごとに、どちらの音を鳴らすかを決める。
 * p が弱い所だけ、q が強い所だけにあると、p が抜けきっても q がまだ入らない量がある。
 * その小節が無音にならないよう、q の音が入るまでは、p で最後に抜ける位置の音を残す
 */
export function moveToward<T>(amount: Amount, p: Pattern<T>, q: Pattern<T>): Pattern<T> {
  const getStart = (ev: Ev<T>) => (ev.w ? ev.w.b : ev.b);
  const getAmountAt = (t: Fraction) => (typeof amount === 'number' ? amount : (amount.queryAt(t)[0]?.v ?? 0));
  const isOver = (ev: Ev<T>) => {
    const t = getStart(ev);
    const a = getAmountAt(t);
    return a >= 1 || a > turn(t);
  };
  const cache = new Map<number, Fraction | null>();
  /** 小節 c に残しておく p の位置。残さなくてよければ null */
  const findKept = (c: Fraction): Fraction | null => {
    const known = cache.get(c.n);
    if (known !== undefined) return known;
    const end = c.add(ONE);
    const empty = !p.query(c, end).some(ev => !isOver(ev)) && !q.query(c, end).some(isOver);
    const last = (empty ? p.queryOnsets(c, end) : [])
      .map(ev => ev.w.b)
      .filter(t => getAmountAt(t) < 1)
      .reduce<Fraction | null>((best, t) => (!best || turn(t) > turn(best) ? t : best), null);
    if (cache.size > 64) cache.clear();
    cache.set(c.n, last);
    return last;
  };
  const stays = (ev: Ev<T>) => !isOver(ev) || !!(ev.w && findKept(ev.w.b.floor())?.eq(ev.w.b));
  return stack([p.filter(stays), q.filter(isOver)]);
}

/** 値を、元の長さの割合 f から t まで(0〜1)に切り取る */
type Cut<T> = (v: T, f: Fraction, t: Fraction) => T;

/**
 * 音の数を増減する。amount は -1〜1。減らすときは拍の弱い音から抜き、どの小節にも 1 つは残す。
 * 増やすときは、空いている所へ直前の音を小さく打ち直す。どちらも小節ごとに順番が決まっているので、
 * 量を少しずつ動かせば、音も一つずつ出入りする。cut(値, 0〜1, 0〜1) と move(値, b, e) は、動く引数を長さに合わせる
 */
export function changeDensity<T extends { vel?: number }>(
  amount: Amount,
  p: Pattern<T>,
  cut: Cut<T>,
  move: (v: T, b: Fraction, e: Fraction) => T,
): Pattern<T> {
  /** 同じ時刻に始まる音 */
  type Group = { t: Fraction; evs: Note<T>[] };
  /** 打ち直す所と、その元の音 */
  type Hit = { t: Fraction; e: Fraction; from: Group; rank: number; vel: number };
  type Plan = { drop: Set<string>; add: Hit[] };
  const plans = new Map<number, Plan>();
  const collectGroups = (c: Fraction) => {
    const m = new Map<string, Group>();
    for (const ev of p.queryOnsets(c, c.add(ONE))) {
      const k = String(ev.w.b);
      const g = m.get(k);
      if (g) g.evs.push(ev);
      else m.set(k, { t: ev.w.b, evs: [ev] });
    }
    return [...m.values()].sort((a, b) => a.t.valueOf() - b.t.valueOf());
  };
  const makePlan = (c: Fraction): Plan => {
    const k = c.n;
    const known = plans.get(k);
    if (known) return known;
    const a = Math.max(-1, Math.min(1, typeof amount === 'number' ? amount : (amount.queryAt(c)[0]?.v ?? 0)));
    const own = collectGroups(c);
    meter.spend(own.length);
    const out: Plan = { drop: new Set(), add: [] };
    if (a < 0)
      for (const g of [...own]
        .sort((x, y) => turn(x.t) - turn(y.t))
        .slice(0, Math.min(own.length - 1, Math.round(own.length * -a))))
        out.drop.add(String(g.t));
    if (a > 0) {
      const last = collectGroups(c.sub(ONE)).at(-1);
      const grid = own.length >= 12 ? 32 : 16;
      const slots: Hit[] = [];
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
    const out: Ev<T>[] = [];
    for (const ev of p.query(b, e)) {
      const { w } = ev;
      if (!w) {
        out.push(ev);
        continue;
      }
      const c = w.b.floor();
      if (makePlan(c).drop.has(String(w.b))) continue;
      /** 鳴っている音を切る、打ち直す所。小節 k から left 小節分を探す */
      const findCut = (k: Fraction, left: number): Fraction | null =>
        left && k.lt(w.e)
          ? (makePlan(k).add.find(g => w.b.lt(g.t) && g.t.lt(w.e))?.t ?? findCut(k.add(ONE), left - 1))
          : null;
      const stop = findCut(c, 5);
      if (stop) out.push(...clip({ ...ev, v: cut(ev.v, F(0), stop.sub(w.b).div(w.e.sub(w.b))) }, w.b, stop, b, e));
      else out.push(ev);
    }
    for (let c = b.floor(); c.lt(e) || c.eq(b); c = c.add(ONE)) {
      meter.spend();
      for (const g of makePlan(c).add)
        for (const ev of g.from.evs)
          out.push(...clip({ ...ev, v: { ...move(ev.v, g.t, g.e), vel: (ev.v.vel ?? 1) * g.vel } }, g.t, g.e, b, e));
    }
    return out;
  }, p.steps);
}

/**
 * 長さ [wb,we] の出来事のうち、断片 [b,e] と重なる部分を返す。
 * 複数の小節にまたがる音は断片に分かれて届くので、断片ごとに切り取れば重複しない。
 */
const clip = <T>(ev: Ev<T>, wb: Fraction, we: Fraction, b: Fraction, e: Fraction): Note<T>[] => {
  if (b.eq(e) ? !(wb.le(b) && b.lt(we)) : !(wb.lt(e) && b.lt(we))) return [];
  return [{ ...ev, w: { b: wb, e: we }, b: max(wb, b), e: min(we, e) }];
};

/** 各音を times 回に刻む */
export const applyPly = <T>(times: number, p: Pattern<T>): Pattern<T> => {
  const n = Math.max(1, Math.round(times));
  return new Pattern(
    (b, e) =>
      p.query(b, e).flatMap(ev => {
        const { w } = ev;
        if (!w) return [];
        const d = w.e.sub(w.b).div(F(n));
        meter.spend(n);
        return Array.from({ length: n }, (_, i) => w.b.add(d.mul(F(i)))).flatMap(s =>
          clip(ev, s, s.add(d), ev.b, ev.e),
        );
      }),
    p.steps,
  );
};

/**
 * 小節を pieces 等分し、order に書いた番号の断片を順に鳴らす。
 * 断片が短い場所に置かれたら、その分だけ速く鳴らす(連打になる)。
 * 切れ目をまたぐ音は、元の順のまま並んでいる所ではつながったまま鳴り、並びが変わった所で切れて鳴り直す。
 * cut(v, f, t) は、元の音の割合 f から t までを切り取った値を返す
 */
export function chop<T>(pieces: number, order: Pattern<unknown>, p: Pattern<T>, cut: Cut<T> = v => v): Pattern<T> {
  /** 枠。b〜e は枠の時刻、from〜to はそのうち問い合わせと重なる所、s は元の断片の始まり */
  type Slot = { b: Fraction; e: Fraction; from: Fraction; to: Fraction; s: Fraction; len: Fraction; loc: Loc[] };
  /** 前か後ろの、どちら側へたどるか */
  type Way = 'back' | 'on';
  /** 一つの小節にかかる枠。table は枠を時刻と断片から引く。runs は、その小節の中で隣へつながっている枠の数 */
  type Bar = { list: Slot[]; table: Map<string, Slot>; runs: Record<Way, Map<Slot, number>> };
  const n = Math.max(1, Math.min(64, Math.round(pieces)));
  const size = ONE.div(F(n));
  const cache = new Map<number, Bar>();
  const makeKey = (b: Fraction, len: Fraction, s: Fraction) => `${b} ${len} ${s}`;
  /** x から way の側へ i 個目の枠が、つながっているならあるはずの所 */
  const locateSpot = (x: Slot, way: Way, i: number) => {
    const k = F(way === 'on' ? i : -i);
    const b = x.b.add(x.len.mul(k));
    const edge = way === 'on' ? b : b.add(x.len).sub(size.div(F(64)));
    return { bar: edge.floor(), key: makeKey(b, x.len, x.s.add(size.mul(k))) };
  };
  /** 小節 c にかかる枠 */
  const collectSlots = (c: Fraction): Bar => {
    const known = cache.get(c.valueOf());
    if (known) return known;
    if (cache.size > 64) cache.clear();
    const list = order.query(c, c.add(ONE)).flatMap(({ w, b, e, v, loc }): Slot[] => {
      if (!w || typeof v !== 'number') return [];
      const k = ((Math.round(v) % n) + n) % n;
      return [{ b: w.b, e: w.e, from: b, to: e, s: w.b.floor().add(size.mul(F(k))), len: w.e.sub(w.b), loc }];
    });
    meter.spend(list.length);
    const table = new Map(list.map(x => [makeKey(x.b, x.len, x.s), x]));
    const early = list.toSorted((x, y) => x.b.valueOf() - y.b.valueOf());
    /** 隣の枠から順に数えるので、一つ足すだけで済む */
    const count = (way: Way, inOrder: Slot[]) => {
      const run = new Map<Slot, number>();
      for (const x of inOrder) {
        const { bar, key } = locateSpot(x, way, 1);
        const y = bar.eq(c) && table.get(key);
        run.set(x, y ? (run.get(y) ?? 0) + 1 : 0);
      }
      return run;
    };
    const made = { list, table, runs: { back: count('back', early), on: count('on', early.toReversed()) } };
    cache.set(c.valueOf(), made);
    return made;
  };
  /** 小節 home の枠 x から way の側へ、つながっている枠の数。most まで数える */
  const follow = (x: Slot, home: Bar, way: Way, most: number): number => {
    meter.spend();
    const run = home.runs[way].get(x) ?? 0;
    if (run >= most) return most;
    const { bar, key } = locateSpot(x, way, run + 1);
    const there = collectSlots(bar);
    const y = there.table.get(key);
    return y ? run + 1 + follow(y, there, way, most - run - 1) : run;
  };
  /** 小節の外へたどった結果。同じ小節でつながっている枠は、どれも同じ所から外へ出る */
  const beyond = new Map<string, { most: number; far: number }>();
  const LONG = 2048; // たどる枠の数の上限
  /** 小節 home の枠 x から way の側へ、長さ gap を埋めるまでにつながっている枠の数。埋まった後の分は、数えすぎることがある */
  const measureJoined = (x: Slot, home: Bar, way: Way, gap: Fraction): number => {
    if (gap.n <= 0) return 0;
    const run = home.runs[way].get(x) ?? 0;
    const need = gap.div(size).valueOf();
    if (run >= need) return run;
    const most = Math.min(LONG, 2 ** Math.ceil(Math.log2(need))); // 使い回せるよう、きりのよい数まで調べる
    const { bar, key } = locateSpot(x, way, run + 1);
    const id = `${way} ${key}`;
    const known = beyond.get(id);
    if (known && (known.most >= most || known.far <= known.most)) return Math.min(LONG, run + known.far);
    const there = collectSlots(bar);
    const y = there.table.get(key);
    const far = y ? 1 + follow(y, there, way, most) : 0;
    if (beyond.size > 1024) beyond.clear();
    beyond.set(id, { most, far });
    return Math.min(LONG, run + far);
  };
  return makeByCycle((b, e, c) => {
    const home = collectSlots(c);
    return home.list.flatMap(o => {
      const from = max(b, o.from);
      const to = min(e, o.to);
      if (b.eq(e) ? !(o.from.le(b) && b.lt(o.to)) : !from.lt(to)) return [];
      const rate = o.len.div(size);
      const moveThere: Move = t => o.s.add(t.sub(o.b).div(rate));
      const moveHere: Move = t => o.b.add(t.sub(o.s).mul(rate));
      return p.query(moveThere(from), moveThere(to)).map(ev => {
        const { w } = ev;
        if (!w) return { ...mapTime(ev, moveHere), loc: [...ev.loc, ...o.loc] };
        const end = o.s.add(size);
        const s = max(w.b, o.s.sub(size.mul(F(measureJoined(o, home, 'back', o.s.sub(w.b))))));
        const t = min(w.e, end.add(size.mul(F(measureJoined(o, home, 'on', w.e.sub(end))))));
        const whole = w.e.sub(w.b);
        const normalize: Move = x => x.sub(w.b).div(whole);
        return {
          ...mapTime({ ...ev, w: { b: s, e: t } }, moveHere),
          v: cut(ev.v, normalize(s), normalize(t)),
          loc: [...ev.loc, ...o.loc],
        };
      });
    });
  }, p.steps);
}

/** 1/grid 刻みの裏拍を amount だけ遅らせる */
export function applySwing<T>(amount: number, grid: number, p: Pattern<T>): Pattern<T> {
  const div = Math.max(1, Math.round(grid));
  const late = F(Math.min(0.9, Math.max(0, amount))).div(F(div));
  const isOdd = (ev: Ev<T>) => !!ev.w && Math.floor(ev.w.b.valueOf() * div + 1e-9) % 2 !== 0;
  return stack([p.filter(ev => !isOdd(ev)), shift(late, p.filter(isOdd))]);
}

/** リズムは beat から、値は p から */
export const applyStructure = <B, T, U>(beat: Pattern<B>, p: Pattern<T>, merge: (v: T, beat: B) => U): Pattern<U> =>
  new Pattern(
    (b, e) =>
      beat
        .query(b, e)
        .flatMap(h =>
          h.w ? p.queryAt(h.w.b).map(ev => ({ ...h, v: merge(ev.v, h.v), loc: [...ev.loc, ...h.loc] })) : [],
        ),
    beat.steps,
  );

/** m が真の間だけ通す */
export const applyMask = <M, T>(m: Pattern<M>, p: Pattern<T>, isTruthy: (v: M) => boolean): Pattern<T> =>
  p.filter(ev => m.queryAt(ev.w ? ev.w.b : ev.b).some(x => isTruthy(x.v)));

/** 同時に鳴る音を順番に鳴らす。rate = 1 小節あたりの音数(0 なら和音を等分) */
export function arpeggiate<T>(mode: string, rate: number, p: Pattern<T>, getPitch: (v: T) => number): Pattern<T> {
  return new Pattern((b, e) => {
    const groups = new Map<string, { evs: Ev<T>[]; w: Span; b: Fraction; e: Fraction }>();
    for (const ev of p.query(b, e)) {
      if (!ev.w) continue;
      const k = `${ev.w.b}-${ev.w.e}-${ev.b}-${ev.e}`;
      const g = groups.get(k);
      if (g) g.evs.push(ev);
      else groups.set(k, { evs: [ev], w: ev.w, b: ev.b, e: ev.e });
    }
    const out: Ev<T>[] = [];
    for (const {
      evs,
      w: { b: s, e: t },
      b: fb,
      e: fe,
    } of groups.values()) {
      evs.sort((x, y) => getPitch(x.v) - getPitch(y.v));
      const order =
        mode === 'down' ? evs.toReversed() : mode === 'updown' ? [...evs, ...evs.slice(1, -1).reverse()] : evs;
      const d = rate > 0 ? ONE.div(F(rate)) : t.sub(s).div(F(order.length));
      const n = Math.ceil(t.sub(s).div(d).valueOf() - 1e-9);
      meter.spend(n);
      for (let i = 0; i < n; i++) {
        const from = s.add(d.mul(F(i)));
        const j = mode === 'random' ? Math.floor(hash(from.valueOf(), 77) * order.length) : i % order.length;
        out.push(...clip(order[j], from, min(from.add(d), t), fb, fe));
      }
    }
    return out;
  }, p.steps);
}

/** euclid の歩数の上限 */
export const LONGEST = 4096;
/** Bjorklund のアルゴリズム。steps 歩に hits 個をできるだけ均等に置く */
export function makeEuclid(hits: number, steps: number, rot = 0): number[] {
  const n = Math.max(1, Math.min(LONGEST, Math.round(steps)));
  meter.spend(n);
  const k = Math.max(0, Math.min(n, Math.round(hits)));
  /** a の一つずつに z を配り、余りをまた配る。a と z の中身は、それぞれどれも同じ */
  const deal = (a: number[][], z: number[][]): number[][] => {
    const m = Math.min(a.length, z.length);
    if (!(m > 1 || (a.length && z.length > 1))) return [...a, ...z];
    if (a.length > m)
      return deal(
        z.map((x, i) => [...a[i], ...x]),
        a.slice(m),
      );
    const times = m === 1 ? z.length - 1 : Math.floor(z.length / m);
    const more = Array.from({ length: times }, () => z[0]).flat();
    return deal(
      a.map(x => [...x, ...more]),
      z.slice(m * times),
    );
  };
  const flat = deal(
    Array.from({ length: k }, () => [1]),
    Array.from({ length: n - k }, () => [0]),
  ).flat();
  return flat.map((_, i) => flat[(((i + rot) % n) + n) % n]);
}

/** 引数もパターンにできる変換。小節の頭で引数を調べて、その小節に適用する */
export function applyPerCycle<T>(args: Amount[], make: (...args: number[]) => Pattern<T>): Pattern<T> {
  if (args.every(a => typeof a === 'number')) return make(...args);
  const cache = new Map<string, Pattern<T>>();
  return makeByCycle((b, e, c) => {
    const vals = args.map(a => (typeof a === 'number' ? a : a.queryAt(c)[0]?.v));
    if (!vals.every(v => typeof v === 'number')) return [];
    const key = vals.join();
    const known = cache.get(key);
    if (known) return known.query(b, e);
    if (cache.size > 64) cache.clear();
    const p = make(...vals);
    cache.set(key, p);
    return p.query(b, e);
  });
}

/**
 * 区間 [b,e] での値。ずっと同じなら数値、途中で動くなら等間隔の値の列を返す。
 * これにより「音が鳴っている間もパラメータが動き続ける」が実現する。
 */
export function sampleCurve(p: Pattern<number>, b: Fraction, e: Fraction): number | number[] | undefined {
  const evs = p.query(b, e);
  if (!evs.length) return undefined;
  const one = evs.length === 1 && evs[0];
  if (one && one.w && one.b.le(b) && e.le(one.e)) return one.v;
  const len = e.sub(b);
  const n = Math.min(128, Math.max(2, Math.ceil(len.valueOf() * 64)));
  meter.spend(n);
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(p.queryAt(b.add(len.mul(F(i, n))))[0]?.v ?? out.at(-1) ?? evs[0].v);
  return out.every(v => v === out[0]) ? out[0] : out;
}
