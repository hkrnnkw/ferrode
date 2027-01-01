// 磁石の画面。いまの音を中央の鉄とし、Claude の案を周りの磁石として置く。
// 円を動かせば、左右で音の明るさ、上下で音の数が、その場で変わる。同じ位置のまま頼めば、その方向の案が返る。
// 案に近づいた分だけ音が入れ替わり、Keep を押すまで曲の文字は変わらない。
// 置き場所は、鳴らして測った明るさ(左右)と音の数(上下)で決め、変化の多い案ほど遠くに置く。

import type { Program } from '../src/lang/program.ts';
import type { Files } from '../src/lang/modules.ts';
import { type Sample, codeOf } from './claude.ts';
import { closest, el } from './dom.ts';
import { ICONS } from './icons.ts';
import { lang, join } from './say.ts';
import { type Heard, listen } from './ear.ts';
import { type Box, type Frame, frameOf, wanted, settleAt } from './orbit.ts';
import {
  type Checked,
  type Take,
  type Where,
  wishOf,
  PARTS,
  TAKES,
  prompt,
  readTakes,
  checkTake,
  placeTake,
  splice,
  lean,
} from './ask.ts';
import { analyze } from '../src/lang/assist.ts';
import { type Gap, type Pole, Sand } from './sand.ts';
import { type Dot, dial, shape, compare, range, TURN } from './dial.ts';

type Side = 'left' | 'right' | 'up' | 'down';
type Point = [x: number, y: number];
const SIDES: Record<Side, Point> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
const WORDS: Record<Side, string> = { left: 'Darker', right: 'Brighter', up: 'Busier', down: 'Simpler' };
// Claude に頼めないと分かる理由と、もう一度頼めるしくじりの伝え方
const LOST = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed']);
const FAILED: Record<string, string> = {
  rate_limited: 'Claude is busy or your usage limit is reached. Try again later',
  session_expired: 'Sign in to Claude again, then retry',
};
const ARROWS: Record<string, Point | undefined> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** 周りに置いた案。old は、Keep する前の形 */
interface Placed extends Checked {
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
/** この画面で何を頼むか。name があればその変奏、なければ新しいパート。brief があれば、すぐに頼む */
export interface Request {
  name?: string | null;
  brief?: string;
  after?: number | null;
}
interface Hooks {
  /** 鳴っている曲の文字と、そのファイル */
  base: () => string;
  files: () => Files;
  /** 曲が取り込んでいるファイル */
  imported: () => Files;
  /** トラックのいまの文 */
  line: (name: string) => string | null;
  names: () => string[];
  scene: () => string | null;
  say: (text: string) => void;
  /** live は鳴っているか */
  draw: () => { program: Program; pos: number; live: boolean };
  /** 試聴する。文が null なら元に戻す */
  hear: (text: string | null, name?: string | null, where?: Where) => void;
  /** トラックが鳴らない場面の名前。場面のせいでなければ空、鳴るなら null */
  silent: (name: string | null) => string | null;
  /** 止まっていれば鳴らし始める */
  wake: () => void;
  /** 採用する */
  keep: (take: Pick<Take, 'name' | 'code'>, where: Where) => void;
  leave: () => void;
  /** Claude に頼めないと分かった */
  lost: () => void;
}
/** 押した所からの、円の中心のずれ */
type Hold = [dx: number, dy: number] | null;
interface Colors {
  ink: string;
  soft: string;
  mark: string;
  on: string;
  spark: string;
}

export class Magnet implements Frame {
  private readonly box: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly hooks: Hooks;
  /** Claude に頼む口。頼めない所では null */
  sample: Sample | null = null;
  /** 変奏するトラック。新しいパートなら null */
  name: string | null = null;
  brief = '';
  /** 最後に頼んだもの */
  asked: string | null = null;
  private where: Where = {};
  private takes: Placed[] = [];
  /** 案ごとの近さ(0〜1) */
  private near: number[] = [];
  /** 円の位置と、そこから決まる [明るさ, 音の数] */
  private p: Point = [0, 0];
  private force: Point = [0, 0];
  private strange = 0.25;
  private busy: AbortController | null = null;
  /** 待っている間の脈 */
  private wait = 0;
  private hold: Hold = null;
  /** 最後に円を動かした時刻 */
  private stir = -1e4;
  private shown = false;
  private still = true;
  private run = 0;
  /** 採用した文を書き込んでいる途中 */
  private keeping = false;
  private line: string | null = null;
  /** いまの音の測り */
  private own: Heard | null = null;
  /** 舞台の寸法 */
  w = 0;
  h = 0;
  small = false;
  R = 0;
  r = 0;
  /** 言葉のある所。砂鉄を空ける */
  private spots: Gap[] = [];
  private boxes: Gap[] = [];
  /** 最後に描いた小節 */
  private last = -1;
  private c: Colors | null = null;
  private memo: { text: string; program: Program } | null = null;

  /* 舞台 */
  private readonly sheet = el('canvas', 'sand');
  private readonly sand = new Sand(this.sheet);
  private readonly stage = el('div', 'stage');
  private readonly labels = el('div', 'labels');
  private readonly front = el('canvas', 'dials');
  private readonly g: CanvasRenderingContext2D;
  private readonly pct = el('b');
  readonly me = el('button', 'me', this.pct);
  private readonly compass: { side: Side; b: HTMLButtonElement }[];
  /* 上の帯 */
  private readonly tabs = el('div', 'tabs');
  private readonly chips = el('div', 'chips');
  private readonly odd = el('input');
  private readonly level = el('output', '', '25');
  private readonly slope = el('span', 'slope', this.odd);
  private readonly seek = el('button', 'seek');
  /* 下の帯 */
  private readonly code = el('code', 'line');
  private readonly drop = el('button', 'drop');
  private readonly ok = el('button', 'keep', 'Keep');

  constructor(box: HTMLElement, bar: HTMLElement, hooks: Hooks) {
    this.box = box;
    this.bar = bar;
    this.hooks = hooks;
    const g = this.front.getContext('2d');
    if (!g) throw new Error('This browser cannot draw on a canvas');
    this.g = g;
    this.compass = (Object.keys(WORDS) as Side[]).map(side => {
      const b = el('button', `side ${side}`, WORDS[side]);
      b.onclick = () => this.nudge(side);
      return { side, b };
    });
    this.stage.append(this.sheet, this.front, ...this.compass.map(c => c.b), this.me, this.labels);
    this.buildRail();
    this.buildBar();
    this.grab();
    this.watch();
  }

  /** 上の帯。トラックの切り替えと、Claude への頼み方 */
  private buildRail(): void {
    this.tabs.setAttribute('role', 'group');
    this.tabs.setAttribute('aria-label', 'Track');
    Object.assign(this.odd, { type: 'range', min: '0', max: '100', value: '25' });
    this.odd.title = 'Left stays close to the current sound. The further right, the further away';
    const fill = () => {
      this.level.textContent = this.odd.value;
      this.slope.style.setProperty('--v', `${this.odd.value}%`);
    };
    fill();
    this.odd.oninput = () => {
      fill();
      this.strange = Number(this.odd.value) / 100;
      this.hooks.say(`Strange ${this.odd.value}. The higher it is, the further the takes go from the current sound`);
      this.paint();
    };
    this.seek.onclick = () => this.ask();
    const strange = el('label', 'odd', 'Strange', this.slope, this.level);
    this.box.append(el('div', 'rail', this.tabs, el('div', 'wish', this.chips, strange, this.seek)), this.stage);
  }

  /** 下の帯。いまの寄せ方の文と、戻す・残す */
  private buildBar(): void {
    this.drop.innerHTML = ICONS.reset;
    this.drop.title = 'Back to the current sound (Esc)';
    this.drop.setAttribute('aria-label', 'Reset');
    this.drop.onclick = () => this.glide([0, 0]);
    this.ok.insertAdjacentHTML('afterbegin', ICONS.keep);
    this.ok.onclick = () => this.keep();
    this.bar.append(this.code, this.drop, this.ok);
  }

  /** 舞台の大きさと、明暗の切り替えに付いていく */
  private watch(): void {
    new ResizeObserver(() => {
      if (this.shown) {
        this.measure();
        this.paint();
      }
    }).observe(this.stage);
    const recolor = () => {
      this.c = null;
      this.paint();
    };
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', recolor);
    new MutationObserver(recolor).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  }

  /** 円に触れているか、滑っている途中か */
  get touched(): boolean {
    return !!this.hold || performance.now() - this.stir < 300;
  }
  get moved(): boolean {
    return this.near.some(n => n >= 0.03) || this.force.some(Boolean);
  }

  /** この画面を開いた・閉じた。閉じても、寄せた音はそのまま鳴り続ける */
  view(on: boolean): void {
    this.shown = on;
    if (on) {
      this.list();
      this.measure();
      this.paint();
    }
  }

  /** name があればそのトラックの変奏、なければ新しいパート。brief があれば、すぐに頼む */
  show({ name = null, brief = '', after = null }: Request = {}): void {
    if (name && name === this.name && !brief) {
      this.paint();
      return;
    }
    this.stop();
    this.home();
    this.name = name;
    this.brief = brief;
    this.where = { after };
    this.takes = [];
    this.near = [];
    this.force = [0, 0];
    this.asked = null;
    this.own = null;
    this.line = this.lineNow;
    this.list();
    this.layout();
    if (brief) void this.ask('Again', '');
    else
      this.hooks.say(
        name
          ? 'Pull the disc and the sound changes at once. Takes asks Claude to go further in that direction'
          : 'Choose a role, and Claude places four takes of a new part',
      );
  }

  /** 曲の側が変わった。試聴は終わっているので中央に戻し、案は新しい曲に合わせて置き直す */
  settle(): void {
    if (this.keeping) return;
    this.home(true);
    if (this.name && !this.lineNow) {
      this.stop();
      this.name = null;
      this.takes = [];
    }
    this.rebase();
  }
  /** 変奏しているトラックの、いまの文 */
  private get lineNow(): string | null {
    return this.name === null ? null : this.hooks.line(this.name);
  }
  private rebase(): void {
    const src = this.hooks.base();
    const line = this.lineNow;
    const changed = this.line !== line;
    this.line = line;
    this.takes = this.takes
      .map(t => ({ ...t, ...checkTake(src, t, { name: this.name, files: this.hooks.files(), ...this.where }) }))
      .filter(t => t.code !== line);
    if (this.shown) this.list();
    this.layout();
    if (changed && this.name && line && this.takes.length) void this.remeasure(this.name);
  }
  /** 中央へ戻す。quiet なら音はもう戻っている */
  private home(quiet = false): void {
    cancelAnimationFrame(this.run);
    const was = this.moved;
    this.p = [0, 0];
    this.force = [0, 0];
    this.near = this.takes.map(() => 0);
    if (was && !quiet) this.hooks.hear(null);
    this.told();
  }
  private stop(): void {
    this.busy?.abort();
    this.busy = null;
  }

  /* ---------- 頼む ---------- */

  /** 引数がなければ、いまの円の位置が頼みになる */
  private async ask(label = 'Takes', wish = wishOf(...this.force, this.strange)): Promise<void> {
    const { sample } = this;
    if (!sample) return;
    if (this.busy) {
      const same = this.asked === label;
      this.stop();
      this.list();
      if (same) {
        this.hooks.say('Stopped');
        this.paint();
        return;
      }
    }
    if (this.takes.length || !this.name) this.home(); // 案を待つ間は、いま作った音のまま聞いていられる
    const ctl = (this.busy = new AbortController());
    const src = this.hooks.base();
    const scene = this.hooks.scene();
    this.takes = [];
    this.near = [];
    this.asked = label;
    this.where = { ...this.where, scene };
    this.list();
    this.layout();
    this.breathe();
    this.hooks.say('Claude is listening to the tune. This can take up to a minute');
    let read = 0;
    let chain: Promise<void> = Promise.resolve();
    const seen = new Set<string>();
    const take = (text: string, done: boolean) => {
      if (this.busy !== ctl) return;
      const all = readTakes(text, done);
      for (; read < all.length && this.takes.length < TAKES; read++) {
        const t = checkTake(src, all[read], { name: this.name, files: this.hooks.files(), ...this.where });
        if (!t || seen.has(t.key) || t.code === this.hooks.line(t.name) || seen.size >= TAKES) continue;
        seen.add(t.key);
        chain = chain.then(() => this.place(t, ctl)).catch(e => console.warn(e));
      }
    };
    try {
      const { text } = await sample(
        prompt({
          src,
          files: this.hooks.imported(),
          name: this.name,
          wish,
          brief: this.brief,
          scene,
          count: TAKES + 1,
          notes: lang === 'ja' ? 'Japanese' : 'English',
        }),
        { cache: false, signal: ctl.signal, onText: ({ text }) => take(text, false) },
      );
      take(text, true);
      await chain;
      if (this.busy !== ctl) return;
      if (!this.moved)
        this.hooks.say(
          this.takes.length
            ? 'Drag the disc toward a take. Notes swap one by one as it gets closer'
            : 'None of the takes would play in this tune. Try again',
        );
    } catch (e) {
      const code = codeOf(e) ?? '';
      if (this.busy !== ctl || code === 'cancelled') return;
      const lost = LOST.has(code);
      this.hooks.say(
        lost ? 'Claude is not available on this page' : (FAILED[code] ?? 'Claude could not finish. Try again'),
      );
      if (lost) {
        this.busy = null;
        this.hooks.lost();
        return;
      }
    } finally {
      if (this.busy === ctl) {
        this.busy = null;
        this.list();
        this.paint();
      }
    }
  }

  /** 届いた案を測って置く。先に置いた案は動かさない */
  private async place(found: Checked, ctl: AbortController): Promise<void> {
    const heard = await listen(found.program, found.name);
    if (this.name) this.own ??= await listen(this.hooks.draw().program, this.name);
    if (this.busy !== ctl) return;
    if (!this.takes.length && this.moved && !this.hold) {
      this.glide([0, 0], 500);
      await new Promise(r => setTimeout(r, 560));
      if (this.busy !== ctl) return;
    }
    const src = this.hooks.base();
    const t = checkTake(src, found, { name: this.name, files: this.hooks.files(), ...this.where }); // 待つ間に曲が変わっていれば、いまの曲で確かめ直す
    if (!t) return;
    this.takes.push({ ...t, heard, up: 0, x: 0, y: 0 });
    this.near.push(0);
    this.layout();
    this.rise();
  }
  /** 新しい磁石が、ゆっくり効き始める */
  private rise(): void {
    const f = () => {
      let more = false;
      for (const t of this.takes)
        if (t.up < 1) {
          t.up = calm.matches ? 1 : Math.min(1, t.up + 0.045);
          more = true;
        }
      this.paint();
      if (more) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  }
  /** 待っている間は、頼んだ方向への引きがゆっくり強弱する */
  private breathe(): void {
    const t0 = performance.now();
    const f = (now: number) => {
      if (!this.busy) {
        this.wait = 0;
        this.paint();
        return;
      }
      this.wait = calm.matches ? 1 : 1 + 0.45 * Math.sin((now - t0) / 700);
      if (this.shown) this.paint();
      setTimeout(() => requestAnimationFrame(f), 30);
    };
    requestAnimationFrame(f);
  }

  /* ---------- 置き場所 ---------- */

  private measure(): void {
    Object.assign(this, frameOf(this.stage.clientWidth, this.stage.clientHeight));
    this.layout();
  }
  private layout(): void {
    if (!this.w) {
      this.told();
      return;
    }
    const base = this.hooks.draw().program;
    const was = this.name ? shape(base, this.name, 0) : [];
    const done: Box[] = [];
    this.takes.forEach((t, i) => {
      if (t.want === undefined || this.own !== t.from) {
        t.want = wanted(this.own, t.heard, i);
        t.from = this.own;
      }
      const far = compare(was, shape(t.program, t.name, 0)).ratio;
      const reach = this.name ? Math.min(1, 0.25 + far * 0.75) : 0.8;
      const { x, y, box } = settleAt(this, { want: t.want, reach, note: t.note }, done);
      t.x = x;
      t.y = y;
      done.push(box);
    });
    this.labels.replaceChildren(...this.takes.map((t, i) => this.tag(t, i)));
    const tags = [...this.labels.querySelectorAll<HTMLElement>('.tag')];
    for (const b of tags) b.style.translate = 'none';
    const at = this.stage.getBoundingClientRect();
    this.spots = [...tags, ...this.compass.map(c => c.b)]
      .filter(b => b.offsetParent)
      .map((b): Gap => {
        const r = b.getBoundingClientRect();
        return [r.left - at.left + r.width / 2, r.top - at.top + r.height / 2, r.width / 2, r.height / 2];
      });
    this.near = this.takes.map((_, i) => this.near[i] ?? 0);
    this.told();
    this.paint();
  }

  /** 案の説明。押せば、その案へ滑る */
  private tag(t: Placed, i: number): HTMLElement {
    const b = el('button', 'tag', t.note || '…');
    b.onclick = () => this.glide([t.x, t.y]);
    b.setAttribute('aria-label', t.note);
    b.dataset.i = String(i);
    const X = this.w / 2;
    const Y = this.h / 2;
    if (this.small) {
      // 狭い画面では、中央から見て外側の上か下に置く。引き寄せた円に隠れない
      const half = 70;
      const up = t.y < 0;
      Object.assign(b.style, {
        left: `${Math.max(half, Math.min(this.w - half, X + t.x))}px`,
        [up ? 'bottom' : 'top']: `${Y + (up ? -t.y : t.y) + this.r + 6}px`,
        transform: 'translateX(-50%)',
        textAlign: 'center',
      });
    } else {
      const left = t.x < 0;
      Object.assign(b.style, {
        [left ? 'right' : 'left']: `${(left ? X - t.x : X + t.x) + this.r + 10}px`,
        top: `${Y + t.y}px`,
        transform: 'translateY(-50%)',
        textAlign: left ? 'right' : 'left',
      });
    }
    return b;
  }

  /** 円が案に重なる分だけ、案の説明を外へ逃がす */
  private dodge(): void {
    const tags = this.labels.querySelectorAll<HTMLElement>('.tag');
    this.boxes = this.spots.map((s, i): Gap => {
      const t = this.takes[i];
      const b = tags[i];
      if (!t || !b) return s;
      const push = Math.min(
        this.R - this.r,
        Math.max(0, this.R + this.r - Math.hypot(this.p[0] - t.x, this.p[1] - t.y)),
      );
      const [x, y] = this.small ? [0, Math.sign(t.y) * push] : [(t.x < 0 ? -1 : 1) * push, 0];
      b.style.translate = `${x}px ${y}px`;
      return [s[0] + x, s[1] + y, s[2], s[3]];
    });
  }

  /* ---------- 引き寄せる ---------- */

  private grab(): void {
    const { me } = this;
    me.onpointerdown = e => {
      me.setPointerCapture(e.pointerId);
      cancelAnimationFrame(this.run);
      this.hold = [e.clientX - this.p[0], e.clientY - this.p[1]];
    };
    me.onpointermove = e => {
      if (this.hold) this.to(e.clientX - this.hold[0], e.clientY - this.hold[1]);
    };
    me.onpointerup = me.onpointercancel = () => {
      if (this.hold) this.release();
      this.hold = null;
    };
    this.box.addEventListener('keydown', e => {
      const d = ARROWS[e.key];
      if (d && e.target === me) {
        e.preventDefault();
        this.to(this.p[0] + d[0] * 14, this.p[1] + d[1] * 14);
      }
      if (e.key === 'Enter' && e.target === me) {
        e.preventDefault();
        if (this.name && !this.busy) void this.ask();
      }
      if (e.target === this.odd) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (this.moved) this.glide([0, 0]);
        else this.hooks.leave();
      }
    });
    this.stage.addEventListener('click', e => {
      const r = this.stage.getBoundingClientRect();
      const x = e.clientX - r.left - this.w / 2;
      const y = e.clientY - r.top - this.h / 2;
      const t = this.takes.find(t => Math.hypot(t.x - x, t.y - y) < this.r * 1.2);
      if (t && !closest(e, '.tag, .side')) this.glide([t.x, t.y]);
    });
  }
  /** 円を動かせる幅と高さの半分。ここまで引くと、明るさや音の数が最大になる */
  private get span(): Point {
    return [Math.max(40, this.w / 2 - this.R - (this.small ? 18 : 50)), Math.max(40, this.h / 2 - this.R - 34)];
  }
  /** 円を離した。その場の音のまま残る。新しいパートには、まだ動かす音がない */
  private release(): void {
    if (this.moved) this.hooks.wake();
    else if (!this.takes.length) this.glide([0, 0], 260);
  }
  /** 端の言葉を押した。もう一方の軸はそのままで、その方向へ少しずつ進む */
  private nudge(side: Side): void {
    const [dx, dy] = SIDES[side];
    const [rx, ry] = this.span;
    const step = (v: number, room: number, d: number) => (d ? Math.max(-room, Math.min(room, v + (d * room) / 3)) : v);
    this.glide([step(this.p[0], rx, dx), step(this.p[1], ry, dy)], 300);
  }
  private to(x: number, y: number): void {
    this.stir = performance.now();
    const mx = this.w / 2 - 40;
    const my = this.h / 2 - 40;
    this.p = [Math.max(-mx, Math.min(mx, x)), Math.max(-my, Math.min(my, y))];
    const snap = this.r * 0.55;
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
    const [rx, ry] = this.span;
    const force: Point = [pull(this.p[0], rx), pull(-this.p[1], ry)];
    const same = near.every((n, i) => n === this.near[i]) && force.every((n, i) => n === this.force[i]);
    this.near = near;
    this.force = force;
    if (!same) {
      this.told();
      this.hooks.hear(
        this.moved ? this.text : null,
        this.takes[near.indexOf(Math.max(...near))]?.name ?? this.name,
        this.where,
      );
    }
    this.paint();
  }
  /** 案や中央へ滑らせる。途中の混ざり方も聞こえるように、ゆっくり */
  private glide([x, y]: Point, time = 900): void {
    cancelAnimationFrame(this.run);
    if (x || y) this.hooks.wake();
    const [a, b] = this.p;
    const t0 = performance.now();
    const ms = calm.matches ? 1 : time;
    const f = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / ms));
      const e = k * k * (3 - 2 * k);
      this.to(a + (x - a) * e, b + (y - b) * e);
      if (k < 1) this.run = requestAnimationFrame(f);
    };
    this.run = requestAnimationFrame(f);
  }
  /** いまの寄せ方を、曲の文字にしたもの */
  private get text(): string {
    return lean(this.lineNow, this.takes, this.near, this.hooks.draw().program, this.force) ?? '';
  }

  private keep(): void {
    if (!this.moved) return;
    const code = this.text;
    const top = this.near.indexOf(Math.max(...this.near));
    const t = this.takes[top];
    const { name } = this;
    const before = this.lineNow;
    const { program } = this.hooks.draw();
    this.keeping = true;
    this.hooks.keep({ name: this.name ?? t.name, code }, this.where);
    this.keeping = false;
    if (this.shown) this.me.focus({ preventScroll: true, focusVisible: false });
    if (!name) {
      this.name = t.name;
      this.takes = [];
      this.asked = null;
      this.brief = '';
      this.home(true);
      this.rebase();
      return;
    }
    const note = lang === 'ja' ? '前の形' : 'Before';
    // program と key は、すぐ後の rebase がいまの曲に合わせて入れ直す
    const old: Placed = { name, code: before ?? '', note, old: true, up: 1, x: 0, y: 0, program, key: '' };
    // 前の形も磁石として残すので、いつでも引き返せる
    const near = new Map(this.takes.map((x, i) => [x, this.near[i]]));
    const most = this.w > 1100 && this.h > 500 ? 4 : 3; // 狭い画面では、遠かった案から外す
    const far = [...near]
      .filter(([x, n]) => !x.old && n < 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, most)
      .map(([x]) => x);
    const rest = this.takes.filter(x => far.includes(x));
    this.takes = this.takes.length ? [...rest, old] : [];
    this.line = null;
    this.home(true);
    this.rebase();
  }
  private async remeasure(name: string): Promise<void> {
    const own = (this.own = await listen(this.hooks.draw().program, name));
    const list = this.takes;
    for (const t of list) t.heard ??= await listen(t.program, t.name);
    if (this.takes === list && this.own === own) this.layout();
  }

  /* ---------- 表示 ---------- */

  list(): void {
    const names = this.hooks.names();
    const had = document.activeElement?.closest('.rail') ? document.activeElement.textContent : '';
    this.tabs.replaceChildren(
      ...[...names, null].map(n => {
        const b = el('button', n ? '' : 'part');
        if (n) b.textContent = n;
        else {
          b.innerHTML = ICONS.spark;
          b.append('Part');
          b.title = 'A new part from Claude';
        }
        b.setAttribute('aria-pressed', String(n === this.name));
        b.onclick = () => this.show({ name: n });
        return b;
      }),
    );
    const wishes = this.brief ? [['Again', '']] : this.name ? [] : PARTS;
    this.chips.replaceChildren(
      ...wishes.map(([label, wish]) => {
        const b = el('button', '', label);
        b.setAttribute('aria-pressed', String(this.asked === label && !!this.busy));
        b.onclick = () => this.ask(label, wish);
        return b;
      }),
    );
    for (const { b } of this.compass) {
      b.hidden = !this.name || !!this.brief;
    }
    this.seek.hidden = !this.name || !!this.brief;
    this.seek.innerHTML = this.busy ? ICONS.close : ICONS.spark;
    this.seek.append(this.busy ? 'Stop' : 'Takes');
    this.seek.title = this.busy ? 'Stop asking' : 'Ask Claude for four takes in the direction of the disc (Enter)';
    this.seek.setAttribute('aria-pressed', String(!!this.busy));
    if (had)
      [...this.tabs.querySelectorAll('button'), ...this.chips.querySelectorAll('button')]
        .find(b => b.textContent === had)
        ?.focus({ preventScroll: true });
    this.tabs.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /** 下の帯と、中央の数字と、四辺の数字。音を変えていれば、変わり方を言葉でも伝える */
  private told(): void {
    const top = Math.max(0, ...this.near);
    const pulled = top >= 0.03;
    this.bar.classList.toggle('on', this.moved);
    this.ok.disabled = this.drop.disabled = !this.moved;
    this.write();
    this.pct.textContent = pulled ? String(Math.round(top * 100)) : '';
    this.me.setAttribute('aria-label', pulled ? `${Math.round(top * 100)}%` : 'Current sound');
    [...this.labels.children].forEach((b, i) => b.classList.toggle('near', this.near[i] >= 0.5));
    const [x, y] = this.force;
    const sides: Record<Side, number> = { left: -x, right: x, up: y, down: -y };
    for (const { side, b } of this.compass) {
      const v = Math.round(Math.max(0, sides[side]) * 100);
      if (v) b.dataset.n = String(v);
      else delete b.dataset.n;
    }
    if (this.moved) this.hooks.say(this.story(top));
  }
  /** いまの文。もとの文から変わった所から先を青くする */
  private write(): void {
    const line = this.lineNow;
    const text = this.moved ? this.text : (line ?? '');
    let at = this.moved ? 0 : text.length;
    if (this.moved && line) while (at < line.length && line[at] === text[at]) at++;
    const rest = at < text.length;
    this.code.replaceChildren(text.slice(0, at), ...(rest ? [el('mark', '', text.slice(at))] : []));
    this.code.scrollTop = at && rest ? this.code.scrollHeight : 0;
  }
  /** いまの寄せ方を伝える言葉。top は、いちばん近い案への近さ */
  private story(top: number): string {
    const quiet = this.hooks.silent(this.name);
    if (quiet !== null)
      return `${this.name} is silent in ${quiet ? `the scene "${quiet}"` : 'this mix'}, so you will not hear it here`;
    if (top < 0.03) {
      const [x, y] = this.force;
      return join([
        x && `${WORDS[x > 0 ? 'right' : 'left']} ${Math.round(Math.abs(x) * 100)}%`,
        y && `${WORDS[y > 0 ? 'up' : 'down']} ${Math.round(Math.abs(y) * 100)}%`,
      ]);
    }
    const { came, left } = compare(this.name ? shape(this.hooks.draw().program, this.name, 0) : [], this.heard(0));
    const change = `${Math.round(top * 100)}%. ${came} in, ${left} out`;
    return this.small ? change : `${this.takes[this.near.indexOf(top)].note || 'Take'}: ${change}`;
  }
  /** いまの寄せ方で鳴る音。鳴っている曲が追いつく前でも、同じ結果になるように文から作る */
  private heard(bar: number): Dot[] {
    const pg = this.hooks.draw().program;
    if (!this.moved) return this.name ? shape(pg, this.name, bar) : [];
    const text = this.text;
    const name = this.name ?? this.takes[this.near.indexOf(Math.max(...this.near))].name;
    if (this.memo?.text !== text) {
      const src = this.hooks.base();
      this.memo = {
        text,
        program: analyze(splice(src, placeTake(src, { name, code: text }, this.where)), null, this.hooks.files())
          .program,
      };
    }
    return shape(this.memo.program, name, bar);
  }

  private colors(): Colors {
    if (this.c) return this.c;
    const css = getComputedStyle(document.documentElement);
    const v = (k: string) => css.getPropertyValue(`--${k}`).trim();
    return (this.c = { ink: v('ink'), soft: v('soft'), mark: v('mark'), on: v('on-ink'), spark: v('spark') });
  }
  private paint(): void {
    this.still = false;
  }
  /** 画面の書き直し。砂鉄は動いたときだけ、針は鳴っている間だけ */
  frame(): void {
    if (!this.shown || !this.w || !this.front.offsetParent) return;
    const { program, pos, live } = this.hooks.draw();
    const bar = Math.floor(pos / TURN) * TURN;
    if (this.still && !live && this.last === bar) return;
    if (!this.still) {
      this.dodge();
      this.drawSand();
      this.moveMe();
    }
    this.still = true;
    this.last = bar;
    this.drawDials(program, bar, live ? pos : null);
  }

  /** 砂鉄を引くもの [x, y, 強さ, 青さ, 半径] */
  private poles(): Pole[] {
    const X = this.w / 2;
    const Y = this.h / 2;
    const poles = this.takes.map((t, i): Pole => [
      X + t.x,
      Y + t.y,
      (0.75 + this.near[i] * 1.1) * t.up,
      this.near[i],
      this.r,
    ]);
    if (!this.name || poles.length || this.brief) return poles;
    // 案がまだなければ、四辺が弱い磁石になる。引いた分だけ強く、青くなる。待っている間は、頼んだ方向がゆっくり脈を打つ
    const [fx, fy] = this.force;
    const still = !fx && !fy;
    return Object.values(SIDES).map(([x, y]): Pole => {
      const n = Math.max(0, x * fx - y * fy);
      const beat = this.busy ? this.wait * (still ? 0.42 : n ? 1 : 0) : 0;
      const hot = Math.min(1, Math.max(n * 0.95, beat * (still ? 1 : 0.35 + n * 0.5)));
      return [X + x * (X + 8), Y + y * (Y + 8), 0.55 + n * 1.1, hot, 0];
    });
  }
  private drawSand(): void {
    const c = this.colors();
    this.sand.draw({
      me: [this.w / 2 + this.p[0], this.h / 2 + this.p[1], this.R],
      poles: this.poles(),
      boxes: this.boxes,
      ink: c.ink,
      hot: c.mark,
      twist: this.strange ** 1.5 * 1.15,
    });
  }
  /** つかむ所を、描いた円に重ねる */
  private moveMe(): void {
    const { R } = this;
    Object.assign(this.me.style, {
      left: `${this.w / 2 + this.p[0] - R}px`,
      top: `${this.h / 2 + this.p[1] - R}px`,
      width: `${R * 2}px`,
      height: `${R * 2}px`,
      fontSize: `${R * (this.near.includes(1) ? 0.27 : 0.33)}px`,
    });
  }
  /** 案の円と、中央の円。head は鳴っている位置で、止まっていれば null */
  private drawDials(program: Program, bar: number, head: number | null): void {
    const c = this.colors();
    const { g, w, h, R, r } = this;
    const X = w / 2;
    const Y = h / 2;
    const [px, py] = this.p;
    this.clear();
    const lists = this.takes.map(t => shape(t.program, t.name, bar));
    this.takes.forEach((t, i) => {
      const color = this.near[i] >= 0.5 ? c.mark : c.ink;
      dial(g, X + t.x, Y + t.y, r, lists[i], {
        ink: color,
        mark: color,
        faint: c.soft,
        span: range([lists[i]]),
        up: t.up,
      });
    });
    // いまの音だけは、鉄の塊。画面で一つだけの重い物にして、つかむ所だと分かるようにする
    g.fillStyle = c.ink;
    g.beginPath();
    g.arc(X + px, Y + py, R, 0, Math.PI * 2);
    g.fill();
    const base = this.name ? shape(program, this.name, bar) : [];
    const now = this.heard(bar);
    const diff = compare(base, now);
    const top = Math.max(0, ...this.near);
    const open = Math.min(1, top / 0.12); // 案に近づくと中央が開いて、数字が入る
    const span = range([base, now, ...(open ? [lists[this.near.indexOf(top)]] : [])]); // 近い案の高さも含めておき、引いている途中で位置が動かないようにする
    dial(g, X + px, Y + py, R, now, {
      ink: c.on,
      mark: c.spark,
      faint: c.on,
      span,
      hole: 0.14 + 0.24 * open * open * (3 - 2 * open),
      fresh: this.moved ? diff.fresh : null,
      gone: this.moved ? diff.gone : [],
      head,
    });
  }
  /** 描く面を舞台の大きさに合わせて、消す */
  private clear(): void {
    const { g, w, h, front } = this;
    const d = Math.min(2, devicePixelRatio || 1);
    const width = Math.round(w * d);
    const height = Math.round(h * d);
    if (front.width !== width || front.height !== height) Object.assign(front, { width, height });
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
  }
}
