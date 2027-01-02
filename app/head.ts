// 上の段を、いつも見えている所の上端に留める。
// 指で触る画面では、文字盤が出てもページの高さは変わらず、見えている窓だけが下へずれることがある。
// position の sticky や fixed は窓のずれに付いていかないので、ずれた分だけ段を下げる。

import { $ } from './dom.ts';

const head = $('head');

/** 上の段が、元の所から下がっているか */
export const isAdrift = (): boolean => head.classList.contains('adrift');

/** 中身を見せてよい上の端。窓の上端か、下がっている段の下 */
export const measureCeiling = (): number => (isAdrift() ? head.getBoundingClientRect().bottom : 0);

/** 窓のずれに、上の段を合わせ続ける */
export function pinHead(): void {
  const view = visualViewport;
  if (!view) return;
  const follow = () => {
    // 指で拡大して見ている間は、大きくなった段が中身を覆うので、付いていかない
    const by = view.scale > 1.01 ? 0 : Math.max(0, view.pageTop);
    head.style.setProperty('--drift', `${by}px`);
    head.classList.toggle('adrift', by > 0);
  };
  view.addEventListener('scroll', follow);
  view.addEventListener('resize', follow);
  addEventListener('scroll', follow, { passive: true });
  follow();
}
