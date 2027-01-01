// 計算の量を数えて、終わりそうにないものを途中で止める。x*1000000000 のような一行で、画面ごと固まらないようにするため。
// 時間ではなく回数で決めるので、どの機械でも同じ所で止まる。

/** 決めた量を超えた。within が受け止める */
class TooMuch extends Error {
  constructor() {
    super('There is too much to work out');
  }
}

class Meter {
  /** あとどれだけ計算してよいか。within の外では限りがない */
  private left = Infinity;

  /** くり返しや写しを作る前に、その数だけ減らす */
  spend(n = 1): void {
    this.left -= n;
    if (!(this.left >= 0)) throw new TooMuch();
  }
  /** 残りを n にする */
  fill(n: number): void {
    this.left = n;
  }
  /** もう残っていない */
  get dry(): boolean {
    return !(this.left > 0);
  }
  /** work を most までの量で行う。超えたらそこで止めて false。入れ子にすると、使った分は外側からも減る */
  within(most: number, work: () => void): boolean {
    const outer = this.left;
    const start = Math.min(most, Math.max(0, outer));
    this.left = start;
    try {
      work();
      return true;
    } catch (e) {
      if (e instanceof TooMuch) return false;
      throw e;
    } finally {
      this.left = outer - (this.left > 0 ? start - this.left : start);
    }
  }
}
export const meter = new Meter();
/** 打ち間違いの候補探しの分。compile のたびに満たす。尽きても候補が出なくなるだけで、曲の側の量は減らさない */
export const guesses = new Meter();
/** 音色・fx・fn の本体を広げた部品の分。これも compile のたびに満たす */
export const parts = new Meter();
