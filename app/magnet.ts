// 磁石。譜面と入れ替わりに、画面の上半分に出す。いまの音を中央の鉄とし、AI の案を周りの磁石として置く。
// 円を動かせば、左右で音の明るさ、上下で音の数が、その場で変わる。同じ位置のまま頼めば、その方向の案が返る。
// 案に近づいた分だけ音が入れ替わり、Keep を押すまで曲の文字は変わらない。
// 置き場所は、鳴らして測った明るさ(左右)と音の数(上下)で決め、変化の多い案ほど遠くに置く。

import type { Files } from '../src/lang/modules.ts';
import { type Checked, type Take, type Where, PARTS, TAKES, joins, appendUnlike, makeWish } from './ask.ts';
import { drawDial, collectDots, compare, measureRange, TURN } from './dial.ts';
import { findClosest, el } from './dom.ts';
import { listen } from './ear.ts';
import { type Ask, Errand } from './errand.ts';
import { ICONS } from './icons.ts';
import { type Frame, type Point, makeFrame, measureSpan } from './orbit.ts';
import { type Choices, type Placed, type Song, Pull } from './pull.ts';
import { type Gap, type Pole, Sand } from './sand.ts';
import { getLang, join } from './say.ts';

type Side = 'left' | 'right' | 'up' | 'down';
const SIDES: Record<Side, Point> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
const WORDS: Record<Side, string> = { left: 'Darker', right: 'Brighter', up: 'Busier', down: 'Simpler' };
const ARROWS: Record<string, Point | undefined> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** この画面で何を頼むか。name があればその変奏、なければ新しいパート。brief があれば、すぐに頼む */
export interface Request {
  name?: string | null;
  brief?: string;
  after?: number | null;
}
interface Hooks extends Song {
  /** 曲が取り込んでいるファイル */
  getImported: () => Files;
  listNames: () => string[];
  getScene: () => string | null;
  say: (text: string) => void;
  /** 試聴する。文が null なら元に戻す */
  hear: (text: string | null, name?: string | null, where?: Where) => void;
  /** トラックが鳴らない場面の名前。場面のせいでなければ空、鳴るなら null */
  findSilentScene: (name: string | null) => string | null;
  /** 止まっていれば鳴らし始める */
  wake: () => void;
  /** 採用する */
  keep: (take: Pick<Take, 'name' | 'code'>, where: Where) => void;
  leave: () => void;
  /** いまの寄せ方を、コードの所に出す。null ならしまう */
  showDraft: (take: Pick<Take, 'name' | 'code'> | null, where?: Where) => void;
  /** 下書きが、まだ鳴らせない書きかけか */
  isStuck: () => boolean;
  /** 下書きを書いている途中か */
  isWriting: () => boolean;
  /** 円が止まった。伸びた下書きの終わりまで見えるようにする */
  onSettle: () => void;
  /** トラックの文が見えるようにする */
  look: (name: string) => void;
  /** 頼み・案・寄せ方のどれかが変わった */
  onChange: () => void;
  /** AI に頼めないと分かった */
  onLost: () => void;
  /** AI につないでいないのに頼まれた。つなぐ所へ案内する */
  invite: () => void;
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
  /** AI に頼む口。頼めない所では null */
  private sample: Ask | null = null;
  private readonly pull: Pull;
  private strange = 0.25;
  /** 答えを待っている頼み */
  private errand: Errand | null = null;
  /** 待っている間の脈 */
  private wait = 0;
  private hold: Hold = null;
  /** 最後に円を動かした時刻 */
  private stir = -1e4;
  private shown = false;
  private still = true;
  private run = 0;
  /** 新しいパートを残したときの、それまでのトラック。取り消してこの並びに戻れば、パートに戻る */
  private earlier: string | null = null;
  /** 同じ頼みで出て、選ばれなかった案の説明 */
  private passed: string[] = [];
  /** トラックの磁石へ移る間、取っておく新しいパートの案 */
  private shelf: Choices | null = null;
  /** ほかへ移る間、取っておく書き直した文。line は、そのときの曲の文 */
  private readonly written = new Map<string, { code: string; line: string | null }>();
  /** 答えを待つ頼みの、前の案。一つも来なければ戻す */
  private spare: Choices | null = null;
  /** 採用した文を書き込んでいる途中 */
  private keeping = false;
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
  /* 下書きの右端の、戻す・残す */
  private readonly drop = el('button', 'drop');
  private readonly ok = el('button', 'keep', 'Keep');

  constructor(box: HTMLElement, bar: HTMLElement, hooks: Hooks) {
    this.box = box;
    this.bar = bar;
    this.hooks = hooks;
    this.pull = new Pull(hooks);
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

  /** 上の帯。トラックの切り替えと、AI への頼み方 */
  private buildRail(): void {
    this.tabs.setAttribute('role', 'group');
    this.tabs.setAttribute('aria-label', 'Track');
    Object.assign(this.odd, { type: 'range', min: '0', max: '100', value: '25' });
    this.odd.title = 'How far the takes go from the current sound';
    const fill = () => {
      this.level.textContent = this.odd.value;
      this.slope.style.setProperty('--v', `${this.odd.value}%`);
    };
    fill();
    this.odd.oninput = () => {
      fill();
      this.strange = Number(this.odd.value) / 100;
      this.paint();
    };
    this.seek.onclick = () => this.ask();
    const strange = el('label', 'odd', 'Strange', this.slope, this.level);
    const back = el('button');
    back.id = 'to-score';
    back.innerHTML = ICONS.score;
    back.title = 'Back to the score (Esc)';
    back.setAttribute('aria-label', 'Back to the score');
    back.onclick = () => this.hooks.leave();
    this.box.append(
      el('div', 'rail', el('div', 'tracks', back, this.tabs), el('div', 'wish', this.chips, strange, this.seek)),
      el('div', 'view', this.stage),
    );
  }

  /** 下書きの右端。戻す・残す */
  private buildBar(): void {
    this.drop.innerHTML = ICONS.reset;
    this.drop.title = 'Back to the current sound (Esc)';
    this.drop.setAttribute('aria-label', 'Reset');
    this.drop.onclick = () => this.choose(null);
    this.ok.insertAdjacentHTML('afterbegin', ICONS.keep);
    this.ok.onclick = () => this.keep();
    this.bar.append(this.drop, this.ok);
    this.bar.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      this.choose(null);
    });
  }

  /** 舞台の大きさと、明暗の切り替えに付いていく */
  private watch(): void {
    new ResizeObserver(() => this.fit()).observe(this.stage);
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
    return this.pull.moved;
  }
  /** 変奏するトラック。新しいパートなら null */
  get name(): string | null {
    return this.pull.name;
  }
  /** 曲と違う音を鳴らしているか */
  get differs(): boolean {
    return this.pull.differs;
  }
  /** まだ曲にないパートを扱っているか */
  get adding(): boolean {
    return this.pull.adding;
  }
  /** 新しいパートの案の一覧 */
  get choices(): Choices {
    return this.pull.choices;
  }
  /** いまの寄せ方で鳴るトラック。新しいパートなら、いちばん近い案の名前 */
  get track(): string | null {
    return this.pull.track;
  }
  /** 答えを待っているか */
  get busy(): boolean {
    return !!this.errand;
  }

  /** 磁石を出した・しまった。しまっても、寄せた音はそのまま鳴り続ける */
  setView(on: boolean): void {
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
    const back = !this.adding && !name && !brief;
    this.stash();
    this.spare = null; // 移った先に、前の案を戻さない
    this.stop();
    this.reset();
    this.earlier = null;
    this.pull.start(name, brief, after);
    if (back && this.shelf) this.pull.reopen(this.shelf);
    if (!name) this.shelf = null;
    if (name) this.hooks.look(name);
    if (name) this.unfold(name);
    this.list();
    this.layOut();
    if (brief) void this.ask('Retake', '');
    else this.hooks.say(name ? 'Pull the disc' : 'Choose a role');
  }

  /** ほかのトラックやパートへ移る前に、届いた案と、書き直した文を取っておく */
  private stash(): void {
    const { pull, name } = this;
    if (this.adding) {
      const now = pull.choices;
      const was = now.takes.length ? now : this.spare;
      if (was?.takes.length) this.shelf = { ...was, where: pull.where };
    } else if (name && pull.seeded) this.written.set(name, { code: pull.text, line: this.hooks.findLine(name) });
  }
  /** 前に書き直したままの文があり、曲の文がそのときと同じなら、続きから始める */
  private unfold(name: string): void {
    const was = this.written.get(name);
    this.written.delete(name);
    if (was && was.line === this.hooks.findLine(name) && !this.pull.edit(was.code)) this.hear();
  }

  /**
   * 曲の側が変わった。試聴は終わっているので中央に戻し、案は新しい曲に合わせて置き直す。
   * 手で書いた文は持ち越すので、続けて鳴らす文を返す
   */
  settle(): { name: string; code: string; where: Where } | null {
    if (this.keeping) return null;
    cancelAnimationFrame(this.run);
    const kept = this.pull.carry(this.hooks.isWriting());
    if (!kept) this.reset(true);
    // 反映の知らせの後に出す
    if (kept === false) setTimeout(() => this.hooks.say('The tune changed there, so your draft was put away'));
    const names = this.hooks.listNames();
    // 書き損じただけなら前の内容のまま鳴っているので、案を残して、直るのを待つ
    if (this.name && this.pull.unread && !names.includes(this.name)) {
      this.spare = null;
      this.stop();
      // 曲を入れ替えても出したままなので、新しい曲の初めのトラックに移る
      const back = this.earlier === names.join();
      this.earlier = null;
      this.pull.start((!back && names.find(n => this.hooks.findLine(n))) || null, '', null);
    }
    this.rebase();
    const { track, text, where } = this.pull;
    return kept && track !== null ? { name: track, code: text, where } : null;
  }
  private rebase(): void {
    const stale = this.pull.rebase();
    if (this.shown) this.list();
    this.layOut();
    if (stale)
      void this.pull.remeasure().then(ok => {
        if (ok) this.layOut();
      });
  }
  /** 中央へ戻す。quiet なら音はもう戻っている */
  private goHome(quiet = false): void {
    cancelAnimationFrame(this.run);
    if (this.pull.center() && !quiet) this.hear();
    this.updateReadout();
  }
  /** 曲の音へ戻す。中央に置いた文も外す。quiet なら音はもう戻っている */
  private reset(quiet = false): void {
    cancelAnimationFrame(this.run);
    const had = this.differs;
    this.pull.uproot();
    this.pull.center();
    if (had && !quiet) this.hear();
    this.updateReadout();
  }
  /** AI に頼めるか */
  get able(): boolean {
    return !!this.sample;
  }
  /** 頼む口を替える。前の口に頼んでいたものは、そこで止める */
  lend(sample: Ask | null): void {
    this.sample = sample;
    if (!this.busy) return;
    this.stop();
    this.hooks.say('Stopped');
    this.list();
    this.paint();
  }
  /** 円を、いまの所で止める。書き始めた文が、滑る円に合わせて変わらないように */
  hush(): void {
    cancelAnimationFrame(this.run);
  }
  private stop(): void {
    this.errand?.stop();
    this.errand = null;
  }
  /** 頼むのをやめる。届いた案は残す */
  cancel(): void {
    this.stop();
    this.list();
    this.hooks.say('Stopped');
    this.paint();
  }

  /* ---------- 頼む ---------- */

  /** 新しいパートを、同じ頼みで考え直してもらう */
  async retry(): Promise<void> {
    const { pull } = this;
    const was = pull.choices;
    if (this.busy || !was.asked) return;
    const { asked } = was;
    const passed = [...this.passed, ...was.takes.flatMap(t => (t.mine ? [] : t.note || []))].slice(-2 * TAKES);
    this.reset();
    const wish = PARTS.find(([label]) => label === asked)?.[1] ?? '';
    await this.ask(asked, appendUnlike(wish, passed), passed);
  }

  /** 引数がなければ、いまの円の位置が頼みになる */
  async ask(label = 'Takes', wish = makeWish(...this.pull.force, this.strange), passed: string[] = []): Promise<void> {
    const { sample } = this;
    if (!sample) {
      this.hooks.invite();
      return;
    }
    if (this.busy) {
      const same = this.pull.asked === label;
      this.cancel();
      if (same) return;
    }
    if (this.pull.unread) {
      this.hooks.say(this.unreadable);
      return;
    }
    if (this.pull.takes.length || !this.name) this.goHome(); // 案を待つ間は、いま作った音のまま聞いていられる
    const errand = (this.errand = new Errand());
    this.passed = passed;
    const src = this.pull.base;
    const scene = this.hooks.getScene();
    const spare = {
      takes: this.pull.takes,
      at: -1,
      asked: this.pull.asked,
      brief: this.pull.brief,
      where: this.pull.where,
    };
    this.spare = spare;
    this.pull.clear(label);
    const where = (this.pull.where = { ...this.pull.where, scene });
    this.list();
    this.layOut();
    this.breathe();
    this.hooks.say('The AI is listening to the tune');
    const end = await errand.run(
      sample,
      {
        src,
        files: this.hooks.getImported(),
        name: this.name,
        wish,
        brief: this.pull.brief,
        scene,
        count: TAKES + 1,
        notes: getLang() === 'ja' ? 'Japanese' : 'English',
      },
      {
        check: raw => {
          const t = this.pull.check(raw, src, where);
          return t && t.code !== this.pull.lineNow ? t : null;
        },
        isFull: () => this.pull.takes.filter(t => !t.mine).length >= TAKES,
        place: t => this.place(t, errand),
      },
    );
    // 一つも来なければ、前の案に戻す。待つ間にほかへ移ったか、頼み直していれば、もう出番はない
    if (this.spare === spare) {
      this.spare = null;
      if (!this.pull.takes.length && spare.takes.length) {
        this.pull.restore(spare);
        this.list();
        this.layOut();
        if (!end) this.hooks.say('Stopped'); // 並べ直すと、寄せ方の知らせに替わることがある
      }
    }
    if (!end) return;
    this.errand = null;
    if (end.kind === 'lost' || end.kind === 'failed') this.hooks.say(end.why);
    if (end.kind === 'lost') this.hooks.onLost();
    if (end.kind === 'done' && !this.moved)
      this.hooks.say(
        this.pull.takes.length
          ? this.shown
            ? 'Drag the disc toward a take'
            : 'Choose a take to hear it'
          : 'None of the takes would play in this tune. Try again',
      );
    this.list();
    this.paint();
  }

  /** 届いた案を測って置く。先に置いた案は動かさない */
  private async place(found: Checked, errand: Errand): Promise<void> {
    const heard = await listen(found.program, found.name);
    await this.pull.hearOwn();
    if (!errand.live) return;
    // 書いている途中なら、円を動かすと文が変わってしまうので、そのままにする
    if (!this.pull.takes.length && this.moved && !this.hold && !this.hooks.isWriting()) {
      this.glide([0, 0], 500);
      await new Promise(r => setTimeout(r, 560));
      if (!errand.live) return;
    }
    if (!this.pull.add(found, heard)) return;
    this.layOut();
    this.rise();
  }
  /** 新しい磁石が、ゆっくり効き始める */
  private rise(): void {
    const animate = () => {
      const rising = this.pull.takes.filter(t => t.up < 1);
      for (const t of rising) t.up = calm.matches ? 1 : Math.min(1, t.up + 0.045);
      this.paint();
      if (rising.length) requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }
  /** 待っている間は、頼んだ方向への引きがゆっくり強弱する */
  private breathe(): void {
    const t0 = performance.now();
    const animate = (now: number) => {
      if (!this.busy) {
        this.wait = 0;
        this.paint();
        return;
      }
      this.wait = calm.matches ? 1 : 1 + 0.45 * Math.sin((now - t0) / 700);
      if (this.shown) this.paint();
      setTimeout(() => requestAnimationFrame(animate), 30);
    };
    requestAnimationFrame(animate);
  }

  /* ---------- 置き場所 ---------- */

  /** 舞台の大きさに合わせ直す */
  fit(): void {
    if (!this.shown) return;
    this.measure();
    this.paint();
  }
  private measure(): void {
    const { w, h, small, R, r } = this;
    Object.assign(this, makeFrame(this.stage.clientWidth, this.stage.clientHeight));
    if (w && !this.hold) this.pull.refit({ w, h, small, R, r }, this);
    this.layOut();
  }
  private layOut(): void {
    if (!this.w) {
      this.updateReadout();
      return;
    }
    this.pull.arrange(this, !!this.hold);
    const { takes } = this.pull;
    this.labels.replaceChildren(...takes.map((t, i) => this.makeTag(t, i)));
    const tags = [...this.labels.querySelectorAll<HTMLElement>('.tag')];
    for (const b of tags) b.style.translate = 'none';
    const at = this.stage.getBoundingClientRect();
    this.spots = [...tags, ...this.compass.map(c => c.b)]
      .filter(b => b.offsetParent)
      .map((b): Gap => {
        const r = b.getBoundingClientRect();
        return [r.left - at.left + r.width / 2, r.top - at.top + r.height / 2, r.width / 2, r.height / 2];
      });
    this.updateReadout();
    this.paint();
  }

  /** 案の説明。押せば、その案へ滑る */
  private makeTag(t: Placed, i: number): HTMLElement {
    const b = el('button', 'tag', t.note || '…');
    b.onclick = () => this.glide(t);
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
    const { takes, p } = this.pull;
    this.boxes = this.spots.map((s, i): Gap => {
      const t = takes[i];
      const b = tags[i];
      if (!t || !b) return s;
      const push = Math.min(this.R - this.r, Math.max(0, this.R + this.r - Math.hypot(p[0] - t.x, p[1] - t.y)));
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
      this.hold = [e.clientX - this.pull.p[0], e.clientY - this.pull.p[1]];
    };
    me.onpointermove = e => {
      if (this.hold) this.moveTo(e.clientX - this.hold[0], e.clientY - this.hold[1]);
    };
    me.onpointerup = me.onpointercancel = () => {
      if (this.hold) this.release();
      this.hold = null;
    };
    this.box.addEventListener('keydown', e => {
      const d = ARROWS[e.key];
      if (d && e.target === me) {
        e.preventDefault();
        const step = this.r * 0.45; // 案の真ん中からなら、一度では離れない
        this.moveTo(this.pull.p[0] + d[0] * step, this.pull.p[1] + d[1] * step);
        this.hooks.onSettle();
        me.scrollIntoView({ block: 'nearest' }); // 低い枠では、舞台の続きが隠れている
      }
      if (e.key === 'Enter' && e.target === me && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (this.name && !this.busy) void this.ask();
      }
      if (e.target === this.odd) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (this.moved) this.glide([0, 0]);
        else if (this.pull.seeded && !this.adding) this.choose(null);
        else this.hooks.leave();
      }
    });
    this.stage.addEventListener('click', e => {
      const r = this.stage.getBoundingClientRect();
      const x = e.clientX - r.left - this.w / 2;
      const y = e.clientY - r.top - this.h / 2;
      const t = this.pull.takes.find(t => Math.hypot(t.x - x, t.y - y) < this.r * 1.2);
      if (t && !findClosest(e, '.tag, .side')) this.glide(t);
    });
  }
  /** 円を離した。その場の音のまま残る。新しいパートには、まだ動かす音がない */
  private release(): void {
    if (this.moved) {
      this.hooks.wake();
      this.hooks.onSettle();
    } else if (!this.pull.takes.length) this.glide([0, 0], 260);
  }
  /** 端の言葉を押した。もう一方の軸はそのままで、その方向へ少しずつ進む */
  private nudge(side: Side): void {
    const [dx, dy] = SIDES[side];
    const [rx, ry] = measureSpan(this);
    const { p } = this.pull;
    const step = (v: number, room: number, d: number) => (d ? Math.max(-room, Math.min(room, v + (d * room) / 3)) : v);
    this.glide([step(p[0], rx, dx), step(p[1], ry, dy)], 300);
  }
  private moveTo(x: number, y: number): void {
    this.stir = performance.now();
    if (this.pull.move(this, x, y)) this.updateSound();
    this.paint();
  }
  /** 寄せ方が変わったので、伝えて鳴らす */
  private updateSound(): void {
    this.updateReadout();
    this.hear();
  }
  private hear(): void {
    const { pull } = this;
    if (!pull.unread) this.hooks.hear(pull.differs ? pull.text : null, pull.track, pull.where);
  }
  /** 新しいパートの案を選んでいれば、それを中央に置き、いまの音として引けるようにする */
  plant(): void {
    if (this.pull.choices.at < 0 || !this.pull.adding) return;
    this.stop();
    this.pull.plant();
    this.list();
    this.layOut();
    this.hooks.say('Pull the disc');
  }
  /** いまの寄せ方の文を、手で直した文にする。鳴らせない文なら音は変えず、理由を返す */
  edit(code: string): string | null {
    const was = this.name;
    cancelAnimationFrame(this.run);
    const fault = this.pull.edit(code, getLang() === 'ja' ? '書き直し' : 'Edited');
    if (fault) return fault;
    if (this.busy && was !== this.name) {
      this.spare = null;
      this.stop(); // 前の名前で頼んだ案は、もう重ねられない
    }
    this.list();
    this.layOut();
    this.hear();
    this.hooks.wake();
    return null;
  }
  /** 直し終えた。明るさや音の数が変わっているので、測って並べ直す */
  async handleEdit(): Promise<void> {
    // 曲の文に書き戻したのなら、何も変えていないのと同じ
    if (this.pull.back) {
      this.reset();
      this.layOut();
    } else if (this.pull.seeded || this.adding) {
      if (await this.pull.retune()) this.layOut();
    }
  }
  /** i 番目の案にする。null なら元の音へ戻す。舞台が見えていなければ、滑らせずにすぐ替える */
  choose(i: number | null): void {
    // 中央に置いた文は、円を戻した後にもう一度戻すか、一覧から選び直すと外れる
    if (this.pull.seeded && !(this.shown && this.moved)) {
      this.stop();
      this.reset();
      this.list();
      this.layOut();
      if (i === null) return;
    }
    if (this.shown) {
      this.glide(i === null ? [0, 0] : this.pull.takes[i]);
      return;
    }
    if (i === null) {
      this.goHome();
      return;
    }
    cancelAnimationFrame(this.run);
    this.pull.choose(i);
    this.updateSound();
    this.hooks.wake();
    this.hooks.onSettle();
  }
  /** 案や中央へ滑らせる。途中の混ざり方も聞こえるように、ゆっくり */
  private glide(to: Point | Placed, time = 900): void {
    // 滑る間に舞台の大きさが変わると、案の位置も変わる。行き先は毎回読み直す
    const getGoal = (): Point => ('x' in to ? [to.x, to.y] : to);
    cancelAnimationFrame(this.run);
    if (getGoal().some(Boolean)) this.hooks.wake();
    const [a, b] = this.pull.p;
    const t0 = performance.now();
    const ms = calm.matches ? 1 : time;
    const animate = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / ms));
      const e = k * k * (3 - 2 * k);
      const [x, y] = getGoal();
      this.moveTo(a + (x - a) * e, b + (y - b) * e);
      if (k < 1) this.run = requestAnimationFrame(animate);
      else this.hooks.onSettle();
    };
    this.run = requestAnimationFrame(animate);
  }
  keep(): void {
    const { pull } = this;
    const name = pull.track;
    if (!pull.differs || name === null || pull.unread || this.hooks.isStuck()) return;
    const earlier = pull.adding ? this.hooks.listNames().join() : this.earlier;
    const before = {
      code: (pull.adding ? pull.lineNow : this.hooks.findLine(name)) ?? '',
      note: getLang() === 'ja' ? '前の形' : 'Before',
      program: this.hooks.getPlayback().program,
    };
    const held = this.held;
    this.keeping = true;
    this.hooks.keep({ name, code: pull.text }, pull.where);
    this.keeping = false;
    this.earlier = earlier;
    if (this.shown) this.me.focus({ preventScroll: true, focusVisible: false });
    pull.cleanUpKept(before, this.w > 1100 && this.h > 300 ? 4 : 3); // 狭い画面では、遠かった案から外す
    this.goHome(true);
    this.rebase();
    if (held) this.rest();
  }

  /* ---------- 表示 ---------- */

  list(): void {
    const names = this.hooks.listNames();
    // 焦点のあるボタン。トラックの名前は注文の文字と同じこともあるので、文字では見分けない
    const had = document.activeElement?.closest<HTMLElement>('.rail [data-key]')?.dataset.key;
    this.tabs.replaceChildren(
      ...[...names, null].map(n => {
        const b = el('button', n ? '' : 'part');
        if (n) b.textContent = n;
        else {
          b.innerHTML = ICONS.plus;
          b.append('Track');
          b.title = 'A new track from the AI';
        }
        b.dataset.key = n === null ? 'part' : `track ${n}`;
        b.setAttribute('aria-pressed', String(this.adding ? n === null : n === this.name));
        b.onclick = () => this.show({ name: n });
        return b;
      }),
    );
    const wishes = this.pull.brief ? [['Retake', '']] : this.name ? [] : PARTS;
    this.chips.replaceChildren(
      ...wishes.map(([label, wish]) => {
        const b = el('button', '', label);
        b.dataset.key = `ask ${label}`;
        b.setAttribute('aria-pressed', String(this.pull.asked === label && this.busy));
        b.onclick = () => this.ask(label, wish);
        return b;
      }),
    );
    for (const { b } of this.compass) {
      b.hidden = !this.name || !!this.pull.brief;
    }
    this.seek.hidden = !this.name || !!this.pull.brief;
    this.seek.innerHTML = this.busy ? ICONS.close : ICONS.spark;
    this.seek.append(this.busy ? 'Stop' : 'Takes');
    this.seek.title = this.busy ? 'Stop asking' : 'Ask the AI for four takes in the direction of the disc (Enter)';
    this.seek.setAttribute('aria-pressed', String(!!this.busy));
    if (had)
      [...this.tabs.querySelectorAll('button'), ...this.chips.querySelectorAll('button')]
        .find(b => b.dataset.key === had)
        ?.focus({ preventScroll: true });
    this.hooks.onChange();
    this.tabs.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /** 下書きと、中央の数字と、四辺の数字。音を変えていれば、変わり方を言葉でも伝える */
  private updateReadout(): void {
    const { top, near } = this.pull;
    const pulled = top >= 0.03;
    const on = this.differs && !this.pull.unread;
    const name = this.pull.track;
    const { held } = this;
    this.drop.disabled = !this.differs;
    this.hooks.showDraft(on && name !== null ? { name, code: this.pull.text } : null, this.pull.where);
    this.guard();
    // 下書きがしまわれるので、焦点をその続きの所へ移す。残すときは keep が移す
    if (held && !on && !this.keeping) this.rest();
    this.pct.textContent = pulled ? String(Math.round(top * 100)) : '';
    this.me.setAttribute('aria-label', pulled ? `${Math.round(top * 100)}%` : 'Current sound');
    [...this.labels.children].forEach((b, i) => b.classList.toggle('near', near[i] >= 0.5));
    const [x, y] = this.pull.force;
    const sides: Record<Side, number> = { left: -x, right: x, up: y, down: -y };
    for (const { side, b } of this.compass) {
      const v = Math.round(Math.max(0, sides[side]) * 100);
      if (v) b.dataset.n = String(v);
      else delete b.dataset.n;
    }
    if (this.moved) this.hooks.say(this.describePull(top));
    this.hooks.onChange();
  }
  /** 下書きか、そのボタンに焦点があるか */
  private get held(): boolean {
    return !!this.bar.parentElement?.contains(document.activeElement);
  }
  private rest(): void {
    if (this.shown) this.me.focus({ preventScroll: true, focusVisible: false });
    else this.hooks.leave();
  }
  /** 曲と同じか、下書きが書きかけで鳴らせない間は、残せない */
  guard(): void {
    this.ok.disabled = !this.differs || this.hooks.isStuck();
  }
  private get unreadable(): string {
    return `The line of ${this.name} has an error. Fix it and apply to pull it again`;
  }
  /** いまの寄せ方を伝える言葉。top は、いちばん近い案への近さ */
  private describePull(top: number): string {
    if (this.pull.unread) return this.unreadable;
    const quiet = this.hooks.findSilentScene(this.name);
    if (quiet !== null)
      return `${this.name} is silent in ${quiet ? `the scene "${quiet}"` : 'this mix'}, so you will not hear it here`;
    const { scene } = this.pull.where;
    const added =
      joins(this.hooks.getBase(), this.pull.track ?? '', scene) && `Keep also adds it to the scene "${scene}"`;
    if (top < 0.03) {
      const [x, y] = this.pull.force;
      return join([
        x && `${WORDS[x > 0 ? 'right' : 'left']} ${Math.round(Math.abs(x) * 100)}%`,
        y && `${WORDS[y > 0 ? 'up' : 'down']} ${Math.round(Math.abs(y) * 100)}%`,
        added,
      ]);
    }
    const { came, left } = compare(this.pull.getBefore(0), this.pull.getSound(0));
    const change = `${Math.round(top * 100)}%. ${came} in, ${left} out`;
    const said = this.small ? change : `${this.pull.takes[this.pull.nearest].note || 'Take'}: ${change}`;
    return added ? join([said, added]) : said;
  }
  private getColors(): Colors {
    if (this.c) return this.c;
    const css = getComputedStyle(document.documentElement);
    const getVar = (k: string) => css.getPropertyValue(`--${k}`).trim();
    return (this.c = {
      ink: getVar('ink'),
      soft: getVar('soft'),
      mark: getVar('mark'),
      on: getVar('on-ink'),
      spark: getVar('spark'),
    });
  }
  private paint(): void {
    this.still = false;
  }
  /** 画面の書き直し。砂鉄は動いたときだけ、針は鳴っている間だけ */
  drawFrame(): void {
    if (!this.shown || !this.w || !this.front.offsetParent) return;
    const { pos, live } = this.hooks.getPlayback();
    const bar = Math.floor(pos / TURN) * TURN;
    if (this.still && !live && this.last === bar) return;
    if (!this.still) {
      this.dodge();
      this.drawSand();
      this.moveMe();
    }
    this.still = true;
    this.last = bar;
    this.drawDials(bar, live ? pos : null);
  }

  /** 砂鉄を引くもの [x, y, 強さ, 青さ, 半径] */
  private listPoles(): Pole[] {
    const X = this.w / 2;
    const Y = this.h / 2;
    const { takes, near } = this.pull;
    const poles = takes.map((t, i): Pole => [X + t.x, Y + t.y, (0.75 + near[i] * 1.1) * t.up, near[i], this.r]);
    if (!this.name || poles.length || this.pull.brief) return poles;
    // 案がまだなければ、四辺が弱い磁石になる。引いた分だけ強く、青くなる。待っている間は、頼んだ方向がゆっくり脈を打つ
    const [fx, fy] = this.pull.force;
    const still = !fx && !fy;
    return Object.values(SIDES).map(([x, y]): Pole => {
      const n = Math.max(0, x * fx - y * fy);
      const beat = this.busy ? this.wait * (still ? 0.42 : n ? 1 : 0) : 0;
      const hot = Math.min(1, Math.max(n * 0.95, beat * (still ? 1 : 0.35 + n * 0.5)));
      return [X + x * (X + 8), Y + y * (Y + 8), 0.55 + n * 1.1, hot, 0];
    });
  }
  private drawSand(): void {
    const c = this.getColors();
    const [x, y] = this.pull.p;
    this.sand.draw({
      me: [this.w / 2 + x, this.h / 2 + y, this.R],
      poles: this.listPoles(),
      boxes: this.boxes,
      ink: c.ink,
      hot: c.mark,
      twist: this.strange ** 1.5 * 1.15,
    });
  }
  /** つかむ所を、描いた円に重ねる */
  private moveMe(): void {
    const { R } = this;
    const { p, near } = this.pull;
    Object.assign(this.me.style, {
      left: `${this.w / 2 + p[0] - R}px`,
      top: `${this.h / 2 + p[1] - R}px`,
      width: `${R * 2}px`,
      height: `${R * 2}px`,
      fontSize: `${R * (near.includes(1) ? 0.27 : 0.33)}px`,
    });
  }
  /** 案の円と、中央の円。head は鳴っている位置で、止まっていれば null */
  private drawDials(bar: number, head: number | null): void {
    const c = this.getColors();
    const { g, w, h, R, r } = this;
    const X = w / 2;
    const Y = h / 2;
    const { takes, near, top, nearest } = this.pull;
    const [px, py] = this.pull.p;
    this.clear();
    const lists = takes.map(t => collectDots(t.program, t.name, bar));
    takes.forEach((t, i) => {
      const color = near[i] >= 0.5 ? c.mark : c.ink;
      drawDial(g, X + t.x, Y + t.y, r, lists[i], {
        ink: color,
        mark: color,
        faint: c.soft,
        span: measureRange([lists[i]]),
        up: t.up,
      });
    });
    // いまの音だけは、鉄の塊。画面で一つだけの重い物にして、つかむ所だと分かるようにする
    g.fillStyle = c.ink;
    g.beginPath();
    g.arc(X + px, Y + py, R, 0, Math.PI * 2);
    g.fill();
    const base = this.pull.getBefore(bar);
    const now = this.pull.getSound(bar);
    const diff = compare(base, now);
    const open = Math.min(1, top / 0.12); // 案に近づくと中央が開いて、数字が入る
    const span = measureRange([base, now, ...(open ? [lists[nearest]] : [])]); // 近い案の高さも含めておき、引いている途中で位置が動かないようにする
    drawDial(g, X + px, Y + py, R, now, {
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
