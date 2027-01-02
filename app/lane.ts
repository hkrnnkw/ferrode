// トラック一つへの操作のうち、譜面の「…」のメニューに入れたもの。
// 上半分は、複製と削除のための文字の書き換え。下半分は、メニューの開け閉め。

import { parse, split } from '../src/lang/parser.ts';
import { filterByType } from '../src/lang/syntax.ts';
import { $, findClosest, el } from './dom.ts';
import type { Change } from './files.ts';
import { type Icon, ICONS } from './icons.ts';

/* ---------- 文字の書き換え ---------- */

/** トラックの文の範囲。nameFrom は名前の位置。書き損じていて読めない文も、行頭の名前だけで見つける */
interface Head {
  name: string;
  nameFrom: number;
  from: number;
  end: number;
}
const listHeads = (src: string): Head[] =>
  split(src).flatMap(({ from, end }) => {
    const m = /^([-!]?[ \t]*)([\p{L}_][\p{L}\p{N}_]*)[ \t]*:/u.exec(src.slice(from, end));
    return m ? [{ name: m[2], nameFrom: from + m[1].length, from, end }] : [];
  });
/** 文字の中の、トラックの名前 */
export const listTracks = (src: string): string[] => listHeads(src).map(h => h.name);

/** 複製に付ける名前。kick なら kick2、kick2 なら kick3。埋まっていれば、その次 */
export function makeCopyName(name: string, taken: ReadonlySet<string>): string {
  const [, stem, digits] = /^(.*?)(\d{0,3})$/su.exec(name) ?? ['', name, ''];
  for (let i = Number(digits || 1) + 1; ; i++) if (!taken.has(stem + i)) return stem + i;
}

/** 離れた所の書き換えを、一度で取り消せるように一つにまとめる */
function gather(src: string, list: Change[]): Change {
  const sorted = list.toSorted((a, b) => a[0] - b[0]);
  const from = sorted[0][0];
  const { text, at } = sorted.reduce((o, [a, b, s]) => ({ text: o.text + src.slice(o.at, a) + s, at: b }), {
    text: '',
    at: from,
  });
  return [from, at, text];
}

/** トラックのすぐ下に、名前だけを変えた写しを足す。元の名前がある場面には、写しも同じように入れる */
export function duplicate(src: string, name: string, copy: string): Change | null {
  const h = listHeads(src).find(x => x.name === name);
  if (!h) return null;
  const line = src.slice(h.from, h.nameFrom) + copy + src.slice(h.nameFrom + name.length, h.end);
  const scenes = filterByType(parse(src).statements, 'scene')
    .flatMap(s => s.items)
    .filter(x => x.v === name)
    .map((x): Change => [x.to, x.to, ` ${x.neg ? '-' : ''}${copy}`]);
  return gather(src, [[h.end, h.end, `\n${line}`], ...scenes]);
}

/** トラックの文を消す。残すと誤りになる、場面の中の名前と、ほかのトラックの duck も外す */
export function remove(src: string, name: string): Change | null {
  const same = listHeads(src).filter(x => x.name === name);
  if (!same.length) return null;
  const line = cutLine(src, same[0]);
  if (same.length > 1) return line; // 同じ名前の文がまだ残る
  const { statements } = parse(src);
  const scenes = filterByType(statements, 'scene')
    .flatMap(s => s.items)
    .filter(x => x.v === name)
    .map((x): Change => {
      const before = /[ \t]*(?:-\s*)?$/.exec(src.slice(0, x.from))?.[0] ?? '';
      return [x.from - before.length, x.to, ''];
    });
  const ducks = filterByType(statements, 'track')
    .filter(t => t.name !== name)
    .flatMap(t => t.stages.map(s => ({ s, before: src.slice(t.from, s.from) })))
    .filter(({ s }) => s.name === 'duck' && s.args[0]?.k === 'word' && s.args[0].v === name)
    .flatMap(({ s, before }): Change[] => {
      const pipe = /\s*\|\s*$/.exec(before);
      return pipe ? [[s.from - pipe[0].length, s.to, '']] : [];
    });
  return gather(src, [line, ...scenes, ...ducks]);
}
/** 文を行ごと消す。前後が空の行なら、空の行が二重に残らないようにする */
function cutLine(src: string, { from, end }: Head): Change {
  const top = from ? src.lastIndexOf('\n', from - 1) + 1 : 0;
  if (end === src.length) return [Math.max(0, top - 1), end, ''];
  const below = end + 1;
  const open = /(^|\n[ \t]*\n)$/.test(src.slice(0, top));
  return [top, below + (open ? (/^(?:[ \t]*\n)*/.exec(src.slice(below))?.[0].length ?? 0) : 0), ''];
}

/* ---------- メニュー ---------- */

export type Deed = 'chop' | 'duplicate' | 'delete';
const DEEDS: [deed: Deed, icon: Icon, text: string, title: string][] = [
  ['chop', 'chop', 'Chop', 'Chop'],
  ['duplicate', 'copy', 'Duplicate', 'Duplicate this track'],
  ['delete', 'bin', 'Delete', 'Delete this track'],
];
const STEPS: Record<string, number | undefined> = { ArrowDown: 1, ArrowUp: -1 };
const EDGE = 8; // 画面の端との間

/** どのトラックの「…」からも開く、一つのメニュー */
export class LaneMenu {
  private readonly box = $('deeds');
  /** 開いたトラック */
  private name = '';
  constructor(press: (name: string, deed: Deed) => void, getChopped: () => string | null) {
    const { box } = this;
    const items = DEEDS.map(([deed, icon, text, title]) => {
      const b = el('button', deed, text);
      b.insertAdjacentHTML('afterbegin', ICONS[icon]);
      b.type = 'button';
      b.title = title;
      b.setAttribute('role', deed === 'chop' ? 'menuitemcheckbox' : 'menuitem');
      b.onclick = () => {
        box.hidePopover(); // 焦点が「…」に戻ってから書き換える
        press(this.name, deed);
      };
      return b;
    });
    box.append(...items);
    $('lanes').addEventListener('click', e => {
      const b = findClosest(e, '.more');
      if (!b) return;
      e.preventDefault(); // ブラウザに任せると、別のトラックへ移らずに閉じ、置く前の場所に一瞬出る
      const name = b.closest('li')?.dataset.name ?? '';
      const again = name === this.name && box.matches(':popover-open');
      box.hidePopover();
      if (again) return;
      this.name = name;
      b.focus({ preventScroll: true }); // 閉じたときに、焦点が戻る所
      items[0].setAttribute('aria-checked', String(getChopped() === name));
      box.showPopover();
      this.place(b);
      items[0].focus({ preventScroll: true });
    });
    box.addEventListener('toggle', e => {
      for (const b of $('lanes').querySelectorAll('.more'))
        b.ariaExpanded = String(e.newState === 'open' && b.closest('li')?.dataset.name === this.name);
    });
    box.addEventListener('keydown', e => {
      const by = STEPS[e.key];
      if (e.key === 'Tab') box.hidePopover();
      if (!by) return;
      e.preventDefault();
      const at = items.findIndex(b => b === document.activeElement);
      items[(at + by + items.length) % items.length].focus();
    });
    // 開いたまま譜面を送ると、ボタンから離れてしまう
    $('score').addEventListener('scroll', () => box.hidePopover());
    addEventListener('resize', () => box.hidePopover());
  }
  /** ボタンのすぐ下に置く。下に入らなければ上 */
  private place(b: HTMLElement): void {
    const { box } = this;
    const r = b.getBoundingClientRect();
    const down = r.bottom + box.offsetHeight + EDGE <= innerHeight;
    box.style.left = `${Math.max(EDGE, Math.min(r.left, innerWidth - box.offsetWidth - EDGE))}px`;
    box.style.top = `${down ? r.bottom : r.top - box.offsetHeight}px`;
  }
}
