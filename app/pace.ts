// 長い計算を、画面を固めない大きさに分けて進める

/** 続けて計算するのは ms ミリ秒まで。そのたびに画面へ手を返し、途中の値を onRest に渡す。戻り値は最後の値 */
export async function runPaced<P, T>(steps: Iterator<P, T, void>, ms: number, onRest?: (soFar: P) => void): Promise<T> {
  const work = () => {
    const until = performance.now() + ms;
    for (;;) {
      const s = steps.next();
      if (s.done || performance.now() > until) return s;
    }
  };
  for (;;) {
    const s = work();
    if (s.done) return s.value;
    onRest?.(s.value);
    await new Promise(r => setTimeout(r));
  }
}
