// 磁石の状態。周りの案と、円の位置と、そこから決まる音。画面には触らない。

import { analyze } from '../src/lang/assist.ts';
import type { Files } from '../src/lang/modules.ts';
import type { Program } from '../src/lang/program.ts';
import { type Checked, type Take, type Where, checkTake, follow, lean, placeTake, splice } from './ask.ts';
import { type Dot, compare, shape } from './dial.ts';
import { type Heard, listen } from './ear.ts';
import { type Box, type Frame, type Point, frameSpan, settleAt, wanted } from './orbit.ts';

/** 周りに置いた案。old は、Keep する前の形 */
export interface Placed extends Checked {
  heard?: Heard;
  /** 効き始めの進み具合(0〜1) */
  up: number;
  old?: boolean;
  /** 置きたい向きと、それを決めたときの、いまの音の測り */
  want?: number;
  from?: Heard | null;
  x: number;
  y: number;
}
/** 引く相手の曲 */
export interface Song {
  /** 鳴っている曲の文字と、そのファイル */
  base: () => string;
  files: () => Files;
  /** トラックのいまの文 */
  line: (name: string) => string | null;
  /** live は鳴っているか */
  draw: () => { program: Program; pos: number; live: boolean };
}

/** 円の中心がここまで近づけば、案に重なったとみなす距離 */
const snapOf = (frame: Frame) => frame.r * 0.55;

/** 円の中心を、動かせる範囲に収める */
function within({ w, h }: Frame, x: number, y: number): Point {
  const mx = w / 2 - 40;
  const my = h / 2 - 40;
  return [Math.max(-mx, Math.min(mx, x)), Math.max(-my, Math.min(my, y))];
}

export class Pull {
  private readonly song: Song;
  /** 変奏するトラック。新しいパートなら null */
  name: string | null = null;
  brief = '';
  /** 最後に頼んだもの */
  asked: string | null = null;
  where: Where = {};
  takes: Placed[] = [];
  /** 案ごとの近さ(0〜1) */
  near: number[] = [];
  /** 円の位置と、そこから決まる [明るさ, 音の数] */
  p: Point = [0, 0];
  force: Point = [0, 0];
  /** いまの音の測り */
  private own: Heard | null = null;
  /** 最後に見た、曲の文字と、いまの文。where.after は、この文字の中での位置 */
  private src = '';
  private line: string | null = null;
  private memo: { text: string; program: Program } | null = null;

  constructor(song: Song) {
    this.song = song;
  }

  /* ---------- いまの寄せ方 ---------- */

  get moved(): boolean {
    return this.near.some(n => n >= 0.03) || this.force.some(Boolean);
  }
  /** いちばん近い案への近さ */
  get top(): number {
    return Math.max(0, ...this.near);
  }
  /** いちばん近い案の番号。案がなければ -1 */
  get nearest(): number {
    return this.near.indexOf(this.top);
  }
  /** 変奏しているトラックの、いまの文 */
  get lineNow(): string | null {
    return this.name === null ? null : this.song.line(this.name);
  }
  /** いまの寄せ方を、曲の文字にしたもの */
  get text(): string {
    return lean(this.lineNow, this.takes, this.near, this.song.draw().program, this.force) ?? '';
  }
  /** いまの寄せ方で鳴るトラック。新しいパートなら、いちばん近い案の名前 */
  get track(): string | null {
    return this.name ?? this.takes[this.nearest]?.name ?? null;
  }
  /** 寄せる前の音 */
  before(bar: number): Dot[] {
    return this.name ? shape(this.song.draw().program, this.name, bar) : [];
  }
  /** いまの寄せ方で鳴る音。鳴っている曲が追いつく前でも、同じ結果になるように文から作る */
  sound(bar: number): Dot[] {
    const name = this.track;
    if (!this.moved || name === null) return this.before(bar);
    const text = this.text;
    if (this.memo?.text !== text) {
      const src = this.song.base();
      this.memo = {
        text,
        program: analyze(splice(src, placeTake(src, { name, code: text }, this.where)), null, this.song.files())
          .program,
      };
    }
    return shape(this.memo.program, name, bar);
  }

  /* ---------- 円を動かす ---------- */

  /** 舞台の大きさが変わった。寄せ方は変えずに、円を同じ割合の所へ移す。案に重ねた円は、arrange が案と一緒に動かす */
  refit(was: Frame, now: Frame): void {
    if (this.top >= 1) return;
    const [ax, ay] = frameSpan(was);
    const [bx, by] = frameSpan(now);
    this.p = within(now, (this.p[0] * bx) / ax, (this.p[1] * by) / ay);
  }
  /** 円を (x, y) へ。音が変わるなら true */
  move(frame: Frame, x: number, y: number): boolean {
    this.p = within(frame, x, y);
    const snap = snapOf(frame);
    const gap = (t: Placed) => Math.hypot(this.p[0] - t.x, this.p[1] - t.y);
    const hit = this.takes.findIndex(t => gap(t) < snap);
    const here = Math.hypot(...this.p) < snap * 0.7;
    const near = this.takes.map((t, i) =>
      here
        ? 0
        : hit >= 0
          ? i === hit
            ? 1
            : 0
          : Math.round(Math.max(0, Math.min(0.99, 1 - (gap(t) - snap) / (Math.hypot(t.x, t.y) - snap))) * 100) / 100,
    );
    // 円の位置そのものが音を変える。案に近づくほど、案の音に場所をゆずる
    const left = 1 - Math.max(0, ...near);
    const pull = (v: number, room: number) => {
      const a = Math.max(-1, Math.min(1, v / room)) * left;
      return here || !this.name || this.brief || Math.abs(a) < 0.04 ? 0 : Math.round(a * 100) / 100;
    };
    const [rx, ry] = frameSpan(frame);
    const force: Point = [pull(this.p[0], rx), pull(-this.p[1], ry)];
    const same = near.every((n, i) => n === this.near[i]) && force.every((n, i) => n === this.force[i]);
    this.near = near;
    this.force = force;
    return !same;
  }
  /** 円を i 番目の案に重ねる。舞台がまだなくてもよく、置き場所が決まれば円も付いていく */
  choose(i: number): void {
    const { x, y } = this.takes[i];
    this.p = [x, y];
    this.force = [0, 0];
    this.near = this.takes.map((_, k) => (k === i ? 1 : 0));
  }
  /** 円を中央へ戻す。音が変わるなら true */
  center(): boolean {
    const was = this.moved;
    this.p = [0, 0];
    this.force = [0, 0];
    this.near = this.takes.map(() => 0);
    return was;
  }

  /* ---------- 案 ---------- */

  /** 別のトラックか、新しいパートに移る */
  start(name: string | null, brief: string, after: number | null): void {
    this.name = name;
    this.brief = brief;
    this.where = { after };
    this.src = this.song.base();
    this.clear(null);
    this.force = [0, 0];
    this.own = null;
    this.line = this.lineNow;
  }
  /** 案を片付けて、asked を頼んだことにする */
  clear(asked: string | null): void {
    this.takes = [];
    this.near = [];
    this.asked = asked;
  }
  /** いまの曲の中で、案を確かめる。where は、src の中での差し込む場所 */
  check(take: Omit<Take, 'name'>, src = this.song.base(), where = this.where): Checked | null {
    return checkTake(src, take, { name: this.name, files: this.song.files(), ...where });
  }
  /** 変奏するトラックがまだ測れていなければ、測る */
  async hearOwn(): Promise<void> {
    if (this.name) this.own ??= await listen(this.song.draw().program, this.name);
  }
  /** 測った案を加える。待つ間に曲が変わっていれば、いまの曲で確かめ直す。使えなくなっていれば false */
  add(found: Checked, heard: Heard): boolean {
    const t = this.check(found);
    if (!t) return false;
    this.takes.push({ ...t, heard, up: 0, x: 0, y: 0 });
    this.near.push(0);
    return true;
  }
  /** 案の置き場所を決める。案に重ねた円は、案と一緒に動かす。held は、円をつかんでいる間 */
  arrange(frame: Frame, held = false): void {
    const on = held ? undefined : this.takes[this.near.indexOf(1)];
    const [dx, dy] = on ? [this.p[0] - on.x, this.p[1] - on.y] : [0, 0];
    const was = this.before(0);
    const done: Box[] = [];
    this.takes.forEach((t, i) => {
      if (t.want === undefined || this.own !== t.from) {
        t.want = wanted(this.own, t.heard, i);
        t.from = this.own;
      }
      const far = compare(was, shape(t.program, t.name, 0)).ratio;
      const reach = this.name ? Math.min(1, 0.25 + far * 0.75) : 0.8;
      const { x, y, boxes } = settleAt(frame, { want: t.want, reach, note: t.note }, done);
      t.x = x;
      t.y = y;
      done.push(...boxes);
    });
    if (on) {
      const k = Math.min(1, (snapOf(frame) * 0.9) / (Math.hypot(dx, dy) || 1)); // 案が小さくなっても、重なったままにする
      this.p = [on.x + dx * k, on.y + dy * k];
    }
    this.near = this.takes.map((_, i) => this.near[i] ?? 0);
  }

  /* ---------- 曲が変わったとき ---------- */

  /** 変奏するトラックの文が、曲から読めないか。なくなったか、書き損じている */
  get unread(): boolean {
    return !!this.name && !this.lineNow;
  }
  /** 案を、いまの曲に合わせ直す。測り直しが要るなら true */
  rebase(): boolean {
    const src = this.song.base();
    const line = this.lineNow;
    const changed = this.line !== line;
    const { after } = this.where;
    if (typeof after === 'number') this.where = { ...this.where, after: follow(this.src, src, after) };
    this.src = src;
    this.line = line;
    this.takes = this.takes.map(t => ({ ...t, ...this.check(t, src) })).filter(t => t.code !== line);
    return changed && !!this.name && !!line && this.takes.length > 0;
  }
  /** いまの音と、まだ測っていない案を測る。待つ間に案やトラックが変わったら false */
  async remeasure(): Promise<boolean> {
    if (!this.name) return false;
    const own = (this.own = await listen(this.song.draw().program, this.name));
    const list = this.takes;
    for (const t of list) t.heard ??= await listen(t.program, t.name);
    return this.takes === list && this.own === own;
  }
  /** いまの寄せ方を曲に書き込んだ後の片付け。old は書き込む前の形で、磁石として残すので、いつでも引き返せる */
  kept(old: Pick<Placed, 'code' | 'note' | 'program'>, most: number): void {
    const { name } = this;
    if (!name) {
      this.name = this.track;
      this.clear(null);
      this.brief = '';
      return;
    }
    const far = new Set(
      this.takes
        .map((t, i): [Placed, number] => [t, this.near[i]])
        .filter(([t, n]) => !t.old && n < 1)
        .sort((a, b) => b[1] - a[1])
        .slice(0, most)
        .map(([t]) => t),
    );
    // program と key は、すぐ後の rebase がいまの曲に合わせて入れ直す
    if (this.takes.length)
      this.takes = [...this.takes.filter(t => far.has(t)), { ...old, name, old: true, up: 1, x: 0, y: 0, key: '' }];
    this.line = null;
  }
}
