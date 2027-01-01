function* from(start: number): Generator<number, never> {
  for (let k = start; ; k++) yield k;
}
/** 呼ぶたびに、start から一つずつ増える数を返すもの */
export const counter = (start: number): (() => number) => {
  const it = from(start);
  return () => it.next().value;
};
