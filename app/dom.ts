// 画面の要素を作る・探すときの、小さな手助け

/** 要素を作る。cls は class、kids は中身 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  ...kids: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids.filter(k => k !== ''));
  return e;
}

/** できごとが起きた所を含む、selector に合う要素 */
export const findClosest = <T extends HTMLElement = HTMLElement>(e: Event, selector: string): T | null =>
  e.target instanceof Element ? e.target.closest<T>(selector) : null;

/** index.html にある部品のうち、種類の決まっているもの。ほかは、ただの HTMLElement として扱う */
interface Parts {
  code: HTMLTextAreaElement;
  roll: HTMLCanvasElement;
  apply: HTMLButtonElement;
  wav: HTMLButtonElement;
  pick: HTMLInputElement;
}
/** index.html にある部品 */
export const $ = <K extends string>(id: K) =>
  document.getElementById(id) as K extends keyof Parts ? Parts[K] : HTMLElement;
