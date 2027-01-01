// 時間は有理数で持つ。小数だと 1/3 を足し続けたときに拍がずれるため。

const gcd = (a: number, b: number): number => {
  while (b) [a, b] = [b, a % b];
  return a;
};

export class Fraction {
  readonly n: number;
  readonly d: number;
  constructor(n: number, d: number) {
    this.n = n;
    this.d = d;
  }
  valueOf(): number {
    return this.n / this.d;
  }
  add(o: Fraction): Fraction {
    return make(this.n * o.d + o.n * this.d, this.d * o.d);
  }
  sub(o: Fraction): Fraction {
    return make(this.n * o.d - o.n * this.d, this.d * o.d);
  }
  mul(o: Fraction): Fraction {
    return make(this.n * o.n, this.d * o.d);
  }
  div(o: Fraction): Fraction {
    return make(this.n * o.d, this.d * o.n);
  }
  floor(): Fraction {
    return new Fraction(Math.floor(this.n / this.d), 1);
  }
  lt(o: Fraction): boolean {
    return this.n * o.d < o.n * this.d;
  }
  le(o: Fraction): boolean {
    return this.n * o.d <= o.n * this.d;
  }
  eq(o: Fraction): boolean {
    return this.n === o.n && this.d === o.d;
  }
  toString(): string {
    return `${this.n}/${this.d}`;
  }
}

function make(n: number, d: number): Fraction {
  if (d < 0) {
    n = -n;
    d = -d;
  }
  // 2^53 を超えたら正確でなくなるので、いちばん近い扱いやすい分数へ丸める
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) return approximate(n / d);
  const g = gcd(Math.abs(n), d) || 1;
  return new Fraction(n / g, d / g);
}

/** 連分数展開による近似。h1/k1 が一つ前、h0/k0 が二つ前の分数 */
function approximate(x: number, maxDen = 100000): Fraction {
  const sign = x < 0 ? -1 : 1;
  const expand = (r: number, h0: number, k0: number, h1: number, k1: number, left: number): Fraction => {
    const a = Math.floor(r);
    const h2 = a * h1 + h0;
    const k2 = a * k1 + k0;
    if (!left || k2 > maxDen) return new Fraction(sign * h1, k1);
    if (r - a < 1e-10) return new Fraction(sign * h2, k2);
    return expand(1 / (r - a), h1, k1, h2, k2, left - 1);
  };
  return expand(Math.abs(x), 0, 1, 1, 0, 24);
}

/** 数値・分子分母から作る */
export function F(n: number | Fraction, d?: number): Fraction {
  if (n instanceof Fraction) return n;
  if (d !== undefined) return make(n, d);
  return Number.isInteger(n) ? new Fraction(n, 1) : approximate(n);
}

export const min = (a: Fraction, b: Fraction): Fraction => (b.lt(a) ? b : a);
export const max = (a: Fraction, b: Fraction): Fraction => (a.lt(b) ? b : a);
export const ZERO = F(0);
export const ONE = F(1);
