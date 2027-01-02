// 磁石で寄せている文の下書き。Keep を押すと変わる行を、コードのその文のすぐ下に重ねて出す。曲の文字には触らない。
// その文が見えない所(ほかのファイルを開いている、重ねると書いている行が隠れる)では、コードの下端に出す。

import { type Take, type Where, placeTake } from './ask.ts';
import { $, el } from './dom.ts';
import type { Editor } from './editor.ts';

/** 差し替わる所。at はその文の終わり、from は変わる最初の行の頭で、そこから at までが was から now に替わる */
export interface Change {
  from: number;
  at: number;
  was: string;
  now: string;
}
/** src の中で、take を入れると変わる行。変わらなければ null */
export function change(src: string, take: Pick<Take, 'name' | 'code'>, after: number | null = null): Change | null {
  const [from, at, put] = placeTake(src, take, { after });
  const old = src.slice(from, at);
  if (!old) return { from: at, at, was: '', now: put.replace(/^\n/, '') };
  if (old === put) return null;
  const a = old.split('\n');
  const b = put.split('\n');
  const k = a.findIndex((row, i) => row !== b[i]);
  const same = k < 0 ? a.length : k;
  const head = a.slice(0, same).join('\n').length + (same && same < a.length ? 1 : 0);
  return { from: from + head, at, was: old.slice(head), now: b.slice(same).join('\n') };
}

const words = (s: string) => s.match(/\s+|[\p{L}\p{N}_.~-]+|[^\s\p{L}\p{N}]/gu) ?? [];
/** now を、was にもある所と、新しい所(fresh)に分ける */
export function compareWords(was: string, now: string): { text: string; fresh: boolean }[] {
  const a = words(was).filter(w => w.trim());
  const b = words(now);
  const solid = b.flatMap((w, j) => (w.trim() ? [j] : []));
  const same = Array.from({ length: a.length + 1 }, () => new Uint16Array(solid.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = solid.length - 1; j >= 0; j--)
      same[i][j] = a[i] === b[solid[j]] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  const kept = new Set<number>();
  for (let i = 0, j = 0; i < a.length && j < solid.length;) {
    if (a[i] === b[solid[j]]) {
      kept.add(solid[j]);
      i++;
      j++;
    } else if (same[i + 1][j] >= same[i][j + 1]) i++;
    else j++;
  }
  const out: { text: string; fresh: boolean }[] = [];
  for (const [j, text] of b.entries()) {
    const last = out.at(-1);
    const fresh = text.trim() ? !kept.has(j) : !!last?.fresh;
    if (last?.fresh === fresh) last.text += text;
    else out.push({ text, fresh });
  }
  return out;
}

interface Hooks {
  /** main の文字 src の中での、差し込む場所 */
  where: (src: string, where: Where) => Where;
}
/** いま出しているもの */
interface Shown {
  take: Pick<Take, 'name' | 'code'>;
  where: Where;
}

export class Draft {
  private readonly box = $('pull');
  private readonly line = el('code', 'line');
  private readonly sheet = $('paint').parentElement ?? $('editor');
  private readonly editor: Editor;
  private readonly hooks: Hooks;
  private shown: Shown | null = null;

  constructor(editor: Editor, hooks: Hooks) {
    this.editor = editor;
    this.hooks = hooks;
    this.box.append(this.line);
    // 下に隠れた文字へ、押した所が抜けないようにする。書いている所の焦点は奪わない
    this.box.addEventListener('mousedown', e => e.preventDefault());
    document.addEventListener('selectionchange', () => this.place());
    new ResizeObserver(() => this.place()).observe(this.sheet);
  }

  /** take を出す。null ならしまう。出し始めに、その文が見えていなければ送る */
  show(take: Shown['take'] | null, where: Where = {}): void {
    const first = !this.shown;
    this.shown = take && { take, where };
    const c = this.place();
    if (first && c && take) this.look(take.name, where);
  }
  /** トラックの文か、新しいパートを差し込む所が見えるように送る */
  look(name: string, where: Where = {}): void {
    if (this.editor.path !== 'main') return;
    const src = this.editor.text;
    const { after } = this.hooks.where(src, where);
    const [from, to] = placeTake(src, { name, code: '' }, { after });
    this.editor.look(from, to);
  }

  /** 文字や画面の幅が変わっても、その文に付いていく */
  place(): Change | null {
    const { box, editor, shown } = this;
    const src = shown && editor.read('main');
    const c = shown && src !== null ? change(src, shown.take, this.hooks.where(src, shown.where).after) : null;
    box.classList.toggle('on', !!c);
    const here = editor.path === 'main';
    editor.mark('old', c && here ? [[c.from, c.at]] : []);
    if (!c) return null;
    if (this.line.textContent !== c.now || this.line.dataset.was !== c.was) {
      this.line.dataset.was = c.was;
      this.line.replaceChildren(...compareWords(c.was, c.now).map(w => (w.fresh ? el('mark', '', w.text) : w.text)));
      // 途中まで寄せた文は案を丸ごと含むので、長い。割合と頭だけが見えればよい
      box.classList.toggle('clip', /^\s*\| toward /m.test(c.now));
    }
    const top = here ? editor.footOf(c.at) : 0;
    this.pin(!here);
    if (!here) return c;
    box.style.top = `${top}px`;
    const caret = editor.caretRow;
    if (caret && caret[0] < top + box.offsetHeight - 1 && caret[1] > top + 1) this.pin(true);
    return c;
  }
  /** コードの下端に出すか、文の下に重ねるか */
  private pin(on: boolean): void {
    const home = on ? $('desk') : this.sheet;
    this.box.classList.toggle('pinned', on);
    if (on) this.box.style.top = ''; // 置き場所は CSS が決める
    if (this.box.parentElement === home) return;
    if (on) $('foot').before(this.box);
    else home.append(this.box);
  }
}
