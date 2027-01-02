// 計算の量を数えて、終わりそうにないものを途中で止める。x*1000000000 のような一行で、画面ごと固まらないようにするため。
// 時間ではなく回数で決めるので、どの機械でも同じ所で止まる。

/** 決めた量を超えた。runWithin が受け止める */
class TooMuch extends Error {
  constructor() {
    super('There is too much to work out');
  }
}

export class Meter {
  private rest = Infinity;

  /** あとどれだけ計算してよいか。runWithin の外では限りがない */
  get left(): number {
    return this.rest;
  }

  /** くり返しや写しを作る前に、その数だけ減らす */
  spend(n = 1): void {
    this.rest -= n;
    if (!(this.rest >= 0)) throw new TooMuch();
  }
  /** 残りを n にする */
  fill(n: number): void {
    this.rest = n;
  }
  /** もう残っていない */
  get dry(): boolean {
    return !(this.rest > 0);
  }
  /**
   * work を most までの量で行う。超えたらそこで止めて false。入れ子にすると、使った分は外側からも減る。
   * 使った量は、work が誤りを投げたときも onSpent に渡す
   */
  runWithin(most: number, work: () => void, onSpent: (used: number) => void = () => {}): boolean {
    const outer = this.rest;
    const start = Math.min(most, Math.max(0, outer));
    this.rest = start;
    try {
      work();
      return true;
    } catch (e) {
      if (e instanceof TooMuch) return false;
      throw e;
    } finally {
      const used = this.rest > 0 ? start - this.rest : start;
      this.rest = outer - used;
      onSpent(used);
    }
  }
}
export const meter = new Meter();
/** 打ち間違いの候補探しの分。compile のたびに満たす。尽きても候補が出なくなるだけで、曲の側の量は減らさない */
export const guesses = new Meter();
/** 音色・fx・fn の本体を広げた部品の分。これも compile のたびに満たす */
export const parts = new Meter();
