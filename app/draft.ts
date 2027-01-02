// 磁石で寄せている文の下書き。Keep を押すと変わる行を、コードのその文のすぐ下に重ねて出す。曲の文字には触らない。
// 戻す・残すのボタンも、その右端に付く。その文の下に出せないとき(ほかのファイルを開いている、送って見えない、
// 重ねると書いている行が隠れる)は、コードの下端に出す。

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
interface Part {
  text: string;
  fresh: boolean;
}
/** now を、was にもある所と、新しい所(fresh)に分ける */
export function compareWords(was: string, now: string): Part[] {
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
  const out: Part[] = [];
  for (const [j, text] of b.entries()) {
    const last = out.at(-1);
    const fresh = text.trim() ? !kept.has(j) : !!last?.fresh;
    if (last?.fresh === fresh) last.text += text;
    else out.push({ text, fresh });
  }
  return out;
}

/** 一行ずつの箱にする。途中まで寄せた文は案を丸ごと含んで長いので、割合と頭だけが見えるように一段に収める */
function rowsOf(parts: Part[]): HTMLElement[] {
  const rows: (HTMLElement | string)[][] = [[]];
  for (const { text, fresh } of parts)
    for (const s of text.split(/(?<=\n)/)) {
      rows[rows.length - 1].push(fresh ? el('mark', '', s) : s);
      if (s.endsWith('\n')) rows.push([]);
    }
  return rows.map(kids => {
    const row = el('span', 'row', ...kids);
    row.classList.toggle('clip', /^\s*\| toward /.test(row.textContent));
    return row;
  });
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
  /** 下端に出しているときの高さ。文の下なら 0 */
  private tall = 0;

  constructor(editor: Editor, hooks: Hooks) {
    this.editor = editor;
    this.hooks = hooks;
    this.box.append(this.line);
    // 下に隠れた文字へ、押した所が抜けないようにする。書いている所の焦点は奪わない
    this.box.addEventListener('mousedown', e => e.preventDefault());
    document.addEventListener('selectionchange', () => {
      // 下端に出した下書きの裏で、書いている行を見失わない。手で送っている間は逆らわない
      if (this.place() && this.tall) this.editor.clear();
    });
    // 狭い画面の早見表は、コードを隠す
    new MutationObserver(() => this.place()).observe($('ref'), { attributeFilter: ['hidden'] });
    $('editor').addEventListener('scroll', () => this.place(), { passive: true });
    new ResizeObserver(() => this.place()).observe(this.sheet);
  }

  /** take を出す。null ならしまう。出し始めに、その文が見えていなければ送る */
  show(take: Shown['take'] | null, where: Where = {}): void {
    const first = !this.shown;
    this.shown = take && { take, where };
    const c = this.place();
    if (!first || !c || !take) return;
    this.look(take.name, where);
    this.place();
  }
  /** トラックの文か、新しいパートを差し込む所が見えるように送る */
  look(name: string, where: Where = {}): void {
    if (this.editor.path !== 'main') return;
    const src = this.editor.text;
    const { after } = this.hooks.where(src, where);
    const [from, to] = placeTake(src, { name, code: '' }, { after });
    this.editor.look(from, to);
  }

  /** 伸びた下書きの終わりまで見えるように送る */
  settle(): void {
    if (!this.place() || this.tall) return;
    const { offsetTop, offsetHeight } = this.box;
    this.editor.stretch([offsetTop, offsetTop + offsetHeight]);
  }

  /** 文字や画面の幅が変わっても、その文に付いていく */
  place(): Change | null {
    const { box, editor, shown } = this;
    const src = shown && editor.read('main');
    const c = shown && src !== null ? change(src, shown.take, this.hooks.where(src, shown.where).after) : null;
    box.classList.toggle('on', !!c);
    const here = editor.path === 'main';
    editor.mark('old', c && here ? [[c.from, c.at]] : []);
    if (!c) {
      this.reserve(0);
      return null;
    }
    if (this.line.textContent !== c.now || this.line.dataset.was !== c.was) {
      this.line.dataset.was = c.was;
      this.line.replaceChildren(...rowsOf(compareWords(c.was, c.now)));
    }
    const top = here ? editor.footOf(c.at) : 0;
    box.style.top = `${top}px`;
    const hidden = getComputedStyle($('desk')).visibility === 'hidden';
    this.pin(!here || hidden || this.covers(top) || !editor.shows(top, this.tall));
    return c;
  }
  /** top に重ねると、書いている行が隠れる */
  private covers(top: number): boolean {
    const caret = this.editor.caretRow;
    return !!caret && caret[0] < top + this.box.scrollHeight - 1 && caret[1] > top + 1;
  }
  /** コードの下端に出すか、文の下に重ねるか。移すと中のボタンの焦点が外れるので、替わるときだけ移す */
  private pin(on: boolean): void {
    const home = on ? $('desk') : this.sheet;
    this.box.classList.toggle('pinned', on);
    if (this.box.parentElement !== home) {
      if (on) $('foot').before(this.box);
      else home.append(this.box);
    }
    this.reserve(on ? this.box.offsetHeight : 0);
  }
  /** 下端に重なる高さを、コードと早見表の送りに伝える */
  private reserve(tall: number): void {
    if (tall === this.tall) return;
    this.tall = tall;
    $('halves').style.setProperty('--pin', `${tall}px`);
  }
}
