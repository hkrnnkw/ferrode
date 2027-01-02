// 磁石の状態。周りの案と、円の位置と、そこから決まる音。画面には触らない。

import { analyze } from '../src/lang/assist.ts';
import type { Files } from '../src/lang/modules.ts';
import type { Program } from '../src/lang/program.ts';
import { type Checked, type Take, type Where, checkTake, whyNot, follow, lean, placeTake, splice } from './ask.ts';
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

/** 曲の文の代わりに、中央に置いた文。新しいパートの案か、手で書き直したもの。引く間は、もう曲にあるように扱う */
interface Seed {
  take: Placed;
  /** 新しいパートなら、中央に置く前の案の一覧と頼み。曲にあるトラックなら null */
  was: { takes: Placed[]; asked: string | null; brief: string } | null;
  /** 曲にあるトラックの、置く前の音の測り */
  own: Heard | null;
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
  private seed: Seed | null = null;
  /** 変奏するトラック。新しいパートなら null。中央に案を置いていれば、その名前 */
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
  /** 曲と違う音か。中央に置いた文は、円を動かさなくても曲にはない音 */
  get differs(): boolean {
    return this.moved || !!this.seed;
  }
  /** まだ曲にないパートか */
  get adding(): boolean {
    return !this.name || !!this.seed?.was;
  }
  /** 曲の文の代わりに、ほかの文を中央に置いているか */
  get seeded(): boolean {
    return !!this.seed;
  }
  /** 新しいパートの案の一覧と、選んでいる番号(なければ -1)。案を中央に置いていても変わらない */
  get choices(): { takes: readonly Placed[]; at: number; asked: string | null; brief: string } {
    const { seed } = this;
    if (seed?.was) return { ...seed.was, at: seed.was.takes.indexOf(seed.take) };
    return { takes: this.takes, at: this.near.indexOf(1), asked: this.asked, brief: this.brief };
  }
  /** 引く相手の曲の文字。中央に置いた案は、もう入っているものとする */
  get base(): string {
    const src = this.song.base();
    return this.seed ? splice(src, placeTake(src, this.seed.take, this.where)) : src;
  }
  private get program(): Program {
    return this.seed?.take.program ?? this.song.draw().program;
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
    if (this.seed) return this.seed.take.code;
    return this.name === null ? null : this.song.line(this.name);
  }
  /** いまの寄せ方を、曲の文字にしたもの */
  get text(): string {
    return lean(this.lineNow, this.takes, this.near, this.program, this.force) ?? '';
  }
  /** いまの寄せ方で鳴るトラック。新しいパートなら、いちばん近い案の名前 */
  get track(): string | null {
    return this.name ?? this.takes[this.nearest]?.name ?? null;
  }
  /** 寄せる前の音 */
  before(bar: number): Dot[] {
    return this.name ? shape(this.program, this.name, bar) : [];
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
  /** 重ねている案を中央に置き、そこから引けるようにする。ほかの案は、その周りに残す */
  plant(): void {
    const take = this.name === null ? this.takes[this.near.indexOf(1)] : undefined;
    if (!take) return;
    const others = this.takes.filter(t => t !== take);
    this.seed = { take, was: { takes: this.takes, asked: this.asked, brief: this.brief }, own: null };
    this.name = take.name;
    this.own = take.heard ?? null;
    this.clear(null);
    this.brief = '';
    this.surround(others);
  }
  /** list を、中央に置いた案の周りに並べる。混ぜた音も同じトラックなので、名前は中央の案にそろえる */
  private surround(list: Placed[]): void {
    const { name } = this;
    if (name === null) return;
    this.takes = list.flatMap(t => {
      const same = this.check({ note: t.note, code: name + t.code.slice(t.name.length) });
      return same ? [{ ...t, ...same, up: 1 }] : [];
    });
    this.center();
  }
  /**
   * いまの寄せ方の文を、手で直した文に替える。引いて変えた分も文に入っているので、円は元へ戻す。
   * 新しいパートなら選んでいる案がその文になり、曲にあるトラックならその文を中央に置く。
   * 鳴らせない文なら何も変えず、理由を返す
   */
  edit(code: string): string | null {
    const { seed } = this;
    const old = seed?.take ?? this.takes[this.nearest];
    const name = this.adding ? null : this.name;
    if (!name && !old) return null;
    const src = this.song.base();
    const files = this.song.files();
    const good = checkTake(src, { code, note: old?.note ?? '' }, { name, files, ...this.where });
    if (!good) return whyNot(src, code, name, files);
    if (name) {
      this.seed = { take: { ...good, up: 1, x: 0, y: 0 }, was: null, own: seed ? seed.own : this.own };
      this.center();
      return null;
    }
    const take = { ...old, ...good };
    const swap = (list: Placed[]) => list.map(t => (t === old ? take : t));
    if (seed?.was) {
      this.seed = { ...seed, take, was: { ...seed.was, takes: swap(seed.was.takes) } };
      this.name = take.name;
      this.surround(this.takes);
    } else {
      this.takes = swap(this.takes);
      this.choose(this.takes.indexOf(take));
    }
    return null;
  }
  /** 中央に置いた文が、曲の文と同じか */
  get back(): boolean {
    return !!this.seed && !this.seed.was && this.seed.take.code === this.song.line(this.name ?? '');
  }
  /** 手で直した文を測り直す。待つ間に替わっていれば false */
  async retune(): Promise<boolean> {
    const now = () => this.seed?.take ?? this.takes[this.near.indexOf(1)];
    const take = now();
    if (!take) return false;
    const heard = await listen(take.program, take.name);
    if (now() !== take) return false;
    take.heard = heard;
    if (this.seed) this.own = heard;
    return true;
  }
  /** 頼み直しても案が来なかったので、前の案に戻す */
  restore(was: { takes: readonly Placed[]; asked: string | null }): void {
    this.takes = [...was.takes];
    this.asked = was.asked;
    this.center();
  }
  /** 中央に置いた文を外す。新しいパートなら一覧の中の選んだ案に、曲にあるトラックなら曲の文に戻る */
  uproot(): void {
    if (!this.seed) return;
    const { take, was, own } = this.seed;
    this.seed = null;
    if (!was) {
      this.own = own;
      return;
    }
    this.name = null;
    this.own = null;
    Object.assign(this, was);
    this.choose(was.takes.indexOf(take));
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
    this.seed = null;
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
  check(take: Omit<Take, 'name'>, src = this.base, where = this.where): Checked | null {
    return checkTake(src, take, { name: this.name, files: this.song.files(), ...where });
  }
  /** 変奏するトラックがまだ測れていなければ、測る */
  async hearOwn(): Promise<void> {
    if (this.name) this.own ??= await listen(this.program, this.name);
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
    const own = (this.own = await listen(this.program, this.name));
    const list = this.takes;
    for (const t of list) t.heard ??= await listen(t.program, t.name);
    return this.takes === list && this.own === own;
  }
  /** いまの寄せ方を曲に書き込んだ後の片付け。old は書き込む前の形で、磁石として残すので、いつでも引き返せる */
  kept(old: Pick<Placed, 'code' | 'note' | 'program'>, most: number): void {
    const { name } = this;
    this.seed = null;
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
