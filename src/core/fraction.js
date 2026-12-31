// 時間は有理数で持つ。小数だと 1/3 を足し続けたときに拍がずれるため。

const gcd = (a, b) => {
  while (b) [a, b] = [b, a % b];
  return a;
};

export class Fraction {
  constructor(n, d) {
    this.n = n;
    this.d = d;
  }
  valueOf() {
    return this.n / this.d;
  }
  add(o) {
    return make(this.n * o.d + o.n * this.d, this.d * o.d);
  }
  sub(o) {
    return make(this.n * o.d - o.n * this.d, this.d * o.d);
  }
  mul(o) {
    return make(this.n * o.n, this.d * o.d);
  }
  div(o) {
    return make(this.n * o.d, this.d * o.n);
  }
  floor() {
    return new Fraction(Math.floor(this.n / this.d), 1);
  }
  lt(o) {
    return this.n * o.d < o.n * this.d;
  }
  le(o) {
    return this.n * o.d <= o.n * this.d;
  }
  eq(o) {
    return this.n === o.n && this.d === o.d;
  }
  toString() {
    return `${this.n}/${this.d}`;
  }
}

function make(n, d) {
  if (d < 0) {
    n = -n;
    d = -d;
  }
  // 2^53 を超えたら正確でなくなるので、いちばん近い扱いやすい分数へ丸める
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) return approximate(n / d);
  const g = gcd(Math.abs(n), d) || 1;
  return new Fraction(n / g, d / g);
}

/** 連分数展開による近似 */
function approximate(x, maxDen = 100000) {
  const sign = x < 0 ? -1 : 1;
  x = Math.abs(x);
  let [h0, k0, h1, k1, r] = [0, 1, 1, 0, x];
  for (let i = 0; i < 24; i++) {
    const a = Math.floor(r);
    const h2 = a * h1 + h0;
    const k2 = a * k1 + k0;
    if (k2 > maxDen) break;
    [h0, k0, h1, k1] = [h1, k1, h2, k2];
    if (r - a < 1e-10) break;
    r = 1 / (r - a);
  }
  return new Fraction(sign * h1, k1);
}

/** 数値・分子分母から作る */
export function F(n, d) {
  if (n instanceof Fraction) return n;
  if (d !== undefined) return make(n, d);
  return Number.isInteger(n) ? new Fraction(n, 1) : approximate(n);
}

export const min = (a, b) => (b.lt(a) ? b : a);
export const max = (a, b) => (a.lt(b) ? b : a);
export const ZERO = F(0);
export const ONE = F(1);
