// 書き直せる要素(contenteditable)の中の文字を、初めから数えた位置で扱う。

import type { Span } from './editor.ts';

/** 初めから数えて i 文字目の、節とその中の位置 */
function findSpot(box: HTMLElement, i: number): [Node, number] {
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let left = i, n = walk.nextNode(); n; n = walk.nextNode()) {
    const size = (n as Text).data.length;
    if (left <= size) return [n, left];
    left -= size;
  }
  return [box, box.childNodes.length];
}
function makeRange(box: HTMLElement, from: number, to: number): Range {
  const r = document.createRange();
  r.setStart(...findSpot(box, from));
  r.setEnd(...findSpot(box, to));
  return r;
}

/** 選んでいる範囲。カーソルなら両端が同じ。この中になければ null */
export function getSelected(box: HTMLElement): Span | null {
  const s = getSelection();
  if (!s?.rangeCount || !box.contains(s.anchorNode) || !box.contains(s.focusNode)) return null;
  const { startContainer, startOffset, endContainer, endOffset } = s.getRangeAt(0);
  const measureUpTo = (n: Node, i: number) => {
    const r = document.createRange();
    r.selectNodeContents(box);
    r.setEnd(n, i);
    return r.toString().length;
  };
  return [measureUpTo(startContainer, startOffset), measureUpTo(endContainer, endOffset)];
}
export function select(box: HTMLElement, [from, to]: Span): void {
  const r = makeRange(box, from, to);
  getSelection()?.setBaseAndExtent(r.startContainer, r.startOffset, r.endContainer, r.endOffset);
}

/** 画面上の点にある文字の位置。文字がなければ null */
export function findOffset(box: HTMLElement, x: number, y: number): number | null {
  const tall = parseFloat(getComputedStyle(box).lineHeight);
  const i = [...box.textContent.split('').keys()].find(i =>
    [...makeRange(box, i, i + 1).getClientRects()].some(
      r => r.width && x >= r.left && x < r.right && Math.abs(y - (r.top + r.bottom) / 2) <= tall / 2,
    ),
  );
  return i ?? null;
}
/** from から to までの場所。折り返していれば、pos のある行だけ */
export function getRect(box: HTMLElement, from: number, to: number, pos: number): DOMRect {
  const here =
    [...makeRange(box, pos, pos + 1).getClientRects()].at(-1) ?? makeRange(box, pos, pos).getBoundingClientRect();
  const all = [...makeRange(box, from, to).getClientRects()];
  return all.find(q => q.width && here.top < q.bottom && here.bottom > q.top) ?? here;
}
/** from から to までを s に替える。ブラウザの取り消しに残る書き方なので、Ctrl+Z で戻せる */
export function swap(box: HTMLElement, from: number, to: number, s: string, sel: Span): void {
  select(box, [from, to]);
  document.execCommand('insertText', false, s);
  select(box, sel);
}
