function* countFrom(start: number): Generator<number, never> {
  for (let k = start; ; k++) yield k;
}
/** 呼ぶたびに、start から一つずつ増える数を返すもの */
export const makeCounter = (start: number): (() => number) => {
  const it = countFrom(start);
  return () => it.next().value;
};
