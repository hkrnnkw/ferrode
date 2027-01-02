// 譜面。パターンは時間の関数なので、まだ鳴っていない未来の音もそのまま描ける。

import type { Loop } from '../src/runtime/transport.ts';
import { F } from '../src/core/fraction.ts';
import type { Program, Track } from '../src/lang/program.ts';
import type { Chop } from './chop.ts';
import { findClosest } from './dom.ts';
import { ICONS } from './icons.ts';
import type { Wave } from './player.ts';
import { tr } from './say.ts';

// 流れる譜面は目が疲れるので、小節の升は動かさない。動くのは再生位置の線だけ。
// 鳴り終えた小節の升には、その先の小節を入れる。

const RULER = 34; // 小節番号と場面の名前を書く帯の高さ
const OUT = 64; // いちばん下の、出力の波形を残す帯の高さ
const STRIP = 84; // 切り分けるために開いた帯の高さ
const FONT = "Archivo, 'Noto Sans JP', sans-serif";

/** 譜面に描く音。on は消音されていない、drum は音色の名前、gone は案へ寄せて抜けた音 */
interface Mark {
  t: number;
  d: number;
  midi: number;
  track: string;
  on: boolean;
  vel: number;
  drum: string;
  gone?: boolean;
}
/** 書き足してきた波形。lo と hi は列ごとの最小と最大、bar と next は次に書く所 */
interface Trace {
  cols: number;
  lo: Float32Array;
  hi: Float32Array;
  bar: number;
  next: number;
}
type Span = [lo: number, hi: number];
/** 譜面を一度描く間の、全体の条件 */
interface View {
  now: number;
  sound: Wave | null;
  /** 1 小節の幅 */
  px: number;
  /** 1 小節に書く波形の列の数 */
  cols: number;
  /** 譜面に示す範囲 */
  mark: Loop | null;
  seen: Seen;
}
/** 見えている小節の音。span はトラックごとの高さの範囲、fresh は案へ寄せて新しく入った音 */
interface Seen {
  bars: Map<number, Mark[]>;
  span: Map<string, Span>;
  fresh: Set<Mark>;
}
/** 音を描く場所。c 小節目のトラック一つ分 */
interface Cell {
  c: number;
  left: number;
  px: number;
  top: number;
  tall: number;
  dim: number;
}
/** 左の列のボタンがすること。見た目の class も同じ名前にする */
export type Act = 'mute' | 'solo' | 'magnet' | 'more' | 'part' | 'grid' | 'clear' | 'hush';
type Press = (name: string | undefined, act: Act, value: string) => void;

interface Face {
  icon?: string;
  text?: string;
  title?: string;
  label?: string;
  pressed?: boolean;
  expanded?: boolean;
}
/** ボタンを 1 つ作る。label は、文字のないボタンの読み上げ */
function makeButton(act: Act, { icon = '', text = '', title, label, ...aria }: Face): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = b.dataset.act = act;
  b.innerHTML = icon;
  if (text) b.append(text);
  if (title) b.title = title;
  if (label) b.setAttribute('aria-label', label);
  for (const [k, v] of Object.entries(aria)) b.setAttribute(`aria-${k}`, String(v));
  return b;
}

/** 左の列の、トラック 1 つ分。chop で開いているトラックには、刻みの道具も並べる */
function buildTrackRow(t: Track, chop: Chop): HTMLElement {
  const li = document.createElement('li');
  li.dataset.name = t.name;
  li.className = [t.mute && 'off', t.solo && 'solo', t.stale && 'stale', t.bus && 'bus'].filter(Boolean).join(' ');
  li.append(makeButton('mute', { text: t.name, title: t.mute ? 'Unmute' : 'Mute', pressed: t.mute }));
  if (t.bus) return li; // バスは音を鳴らさないので、独奏も切り分けもできず、メニューも出さない
  const open = t.name === chop.name;
  const more = makeButton('more', { icon: ICONS.more, title: 'Menu', label: `Menu of ${t.name}`, expanded: false });
  more.setAttribute('popovertarget', 'deeds'); // 押したときに、外を押したとみなされて先に閉じるのを防ぐ。開け閉めは lane.ts
  more.setAttribute('aria-haspopup', 'menu');
  li.append(
    makeButton('solo', { icon: ICONS.solo, title: 'Solo', label: `Solo ${t.name}`, pressed: t.solo }),
    makeButton('magnet', {
      icon: ICONS.magnet,
      title: 'Pull the disc to change the sound',
      label: `Pull the sound of ${t.name}`,
    }),
    more,
  );
  if (open) {
    li.append(buildChopTools(chop));
    li.classList.add('open');
  }
  return li;
}
/** 試聴している新しいパート。まだコードにないので、消音も独奏もできない */
function buildTrialRow(t: Track): HTMLElement {
  const li = document.createElement('li');
  li.className = 'trial';
  li.textContent = t.name;
  return li;
}
/** 刻みの幅と、断片を元に戻すボタン */
function buildChopTools({ grids, grid, edited }: Chop): HTMLElement {
  const tools = document.createElement('div');
  tools.className = 'tools';
  for (const n of grids) {
    const b = makeButton('grid', { text: String(n), title: `Cut the bar into ${n}`, pressed: n === grid });
    b.value = String(n);
    tools.append(b);
  }
  const clear = makeButton('clear', { icon: ICONS.reset, title: 'Put every slice back', label: 'Reset the slices' });
  clear.disabled = !edited;
  tools.append(clear);
  return tools;
}
/** 左の列のいちばん下。新しいパートと、全体の消音 */
function buildOutRow(quiet: boolean, adding: boolean): HTMLElement {
  const li = document.createElement('li');
  li.className = 'out';
  li.style.height = `${OUT}px`;
  li.append(
    makeButton('part', { icon: ICONS.plus, text: 'Track', title: 'A new track from the AI', expanded: adding }),
    makeButton('hush', {
      icon: quiet ? ICONS.silent : ICONS.output,
      title: quiet ? 'Turn the sound back on' : 'Turn all sound off',
      label: 'Mute all',
      pressed: quiet,
    }),
  );
  return li;
}

/** いちばん前に入れたものを捨てる */
function dropOldest<K>(m: Map<K, unknown>): void {
  for (const k of m.keys()) {
    m.delete(k);
    return;
  }
}

export class Score {
  private readonly canvas: HTMLCanvasElement;
  private readonly list: HTMLElement;
  private readonly g: CanvasRenderingContext2D;
  /** 描いた小節の音。Program と小節ごと */
  private readonly cache = new Map<Program, Map<number, Mark[]>>();
  /** 画面の色 */
  private c: Record<string, string> = {};
  /** トラック 1 つの高さ。枠の高さが変わっても変えない */
  private lane = 34;
  /** 切り分けで開いているトラックの番号。なければ -1 */
  private open = -1;
  private count = 0;
  private index = new Map<string, number>();
  /** バスの番号と、どこから受け取っているかと、かけている fx */
  private buses: [i: number, from: string, fx: string][] = [];
  /** 試聴している間の、元の曲とトラック */
  private was: { program: Program; name: string } | null = null;
  private trace: Trace | null = null;
  private w = 0;
  private h = 0;
  private d = 1;
  private slots = 0;
  /** 升に入っている小節 */
  private shown: number[] = [];
  /** 止まっている間に描いた絵の条件。同じなら描き直さない。絵が古くなったら空にする */
  private drawn = '';
  constructor(canvas: HTMLCanvasElement, list: HTMLElement, press: Press) {
    const g = canvas.getContext('2d');
    if (!g) throw new Error('This browser cannot draw on a canvas');
    this.canvas = canvas;
    this.list = list;
    this.g = g;
    canvas.addEventListener('contextrestored', () => this.markStale());
    document.fonts?.addEventListener('loadingdone', () => this.markStale());
    list.addEventListener('click', e => {
      const b = findClosest<HTMLButtonElement>(e, 'button');
      if (b) press(b.closest('li')?.dataset.name, b.dataset.act as Act, b.value);
    });
    this.updateInk();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.updateInk());
    new MutationObserver(() => this.updateInk()).observe(document.documentElement, { attributeFilter: ['data-theme'] });
    new ResizeObserver(() => this.fit()).observe(canvas.parentElement ?? canvas);
  }

  /** 色は style/color.css の役割から取る */
  private updateInk(): void {
    const css = getComputedStyle(document.documentElement);
    this.c = Object.fromEntries(
      ['lit', 'plate', 'field', 'band', 'ink', 'on-ink', 'on-hot', 'soft', 'line', 'hair', 'hot', 'trail'].map(k => [
        k,
        css.getPropertyValue(`--${k}`).trim(),
      ]),
    );
    this.markStale();
  }
  private markStale(): void {
    this.drawn = '';
  }

  clear(): void {
    this.trace = null;
    this.markStale();
  }

  /** 再生位置が前回から進んだ分だけ、波形を書き足す。描いた所は、次に同じ升へ来るまで動かない */
  private record(now: number, sound: Wave, slots: number, cols: number): void {
    const size = slots * cols;
    const bar = Math.floor(now);
    const end = Math.floor((now - bar) * cols);
    if (this.trace?.cols !== cols || this.trace.lo.length !== size)
      this.trace = { cols, lo: new Float32Array(size), hi: new Float32Array(size).fill(NaN), bar, next: end };
    const t = this.trace;
    // past は、その小節の頭から今までに過ぎた小節数
    const fill = (to: number, past: number) => {
      for (let k = t.next, at = (t.bar % slots) * cols; k < to; k++) {
        const r = sound(past - k / cols, past - (k + 1) / cols);
        t.lo[at + k] = r ? r[0] : 0;
        t.hi[at + k] = r ? r[1] : NaN;
      }
    };
    if (t.bar !== bar || end < t.next - cols / 2) {
      fill(cols, now - bar + 1);
      t.bar = bar;
      t.next = 0;
    } // 繰り返しで頭に戻ったときも、前の小節を最後まで書いてから移る
    fill(end, now - bar);
    t.next = Math.max(t.next, end);
  }

  /** from 列から to 列までの波形を塗る */
  private drawWave(t: Trace, from: number, to: number, left: number, step: number, mid: number, color: string): void {
    const { g } = this;
    const amp = OUT / 2 - 4;
    const toY = (v: number) => mid - Math.sign(v) * Math.min(1, Math.abs(v)) ** 0.75 * amp; // 小さい音も見えるように少し持ち上げる
    g.fillStyle = color;
    for (let i = from; i < to; i++)
      if (!Number.isNaN(t.hi[i])) {
        const top = toY(t.hi[i]);
        g.fillRect(left + (i - from) * step, top, step, Math.max(1, toY(t.lo[i]) - top));
      }
  }

  /** トラック i の上端 */
  private getTop(i: number): number {
    return RULER + i * this.lane + (this.open >= 0 && i > this.open ? STRIP : 0);
  }

  /** 枠の大きさに合わせる。行の高さはそのままで、余れば出力の波形の上を空け、収まらなければ縦に送る */
  fit(): void {
    const around = this.canvas.parentElement ?? this.canvas;
    if (!around.clientHeight) return; // 磁石を出していて、見えていない
    const h = Math.max(around.clientHeight, this.getTop(Math.max(1, this.count)) + OUT);
    this.canvas.style.height = `${h}px`; // 前の高さのまま幅を測ると、はみ出してスクロールバーの分だけ狭くなる
    const w = around.clientWidth - this.list.offsetWidth;
    const d = devicePixelRatio || 1;
    if (this.w === w && this.h === h && this.d === d) return;
    Object.assign(this, { w, h, d });
    this.canvas.width = w * d;
    this.canvas.height = h * d;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.markStale();
  }

  /** was は、試聴している間の、元の曲とトラック。adding は、新しいパートの帯を開いているか */
  setProgram(
    program: Program,
    chop: Chop,
    { quiet = false, adding = false, was = null }: { quiet?: boolean; adding?: boolean; was?: Score['was'] } = {},
  ): void {
    this.markStale();
    this.was = was;
    const tracks = [...program.tracks.values()];
    this.count = tracks.length;
    this.lane = tracks.length > 7 ? 30 : 38;
    this.open = tracks.findIndex(t => t.name === chop.name);
    const around = this.list.parentElement ?? this.list;
    around.style.setProperty('--lane', `${this.lane}px`);
    around.style.setProperty('--strip', `${STRIP}px`);
    this.list.style.paddingTop = `${RULER}px`;
    const isTrial = (t: Track) => t.name === was?.name && !was.program.tracks.has(t.name);
    const had = !!this.list.querySelector('.trial');
    this.relist([
      ...tracks.map(t => (isTrial(t) ? buildTrialRow(t) : buildTrackRow(t, chop))),
      buildOutRow(quiet, adding),
    ]);
    // バスは音を鳴らさないので、譜面の代わりにどこから受け取っているかを示す
    this.buses = tracks
      .flatMap((t, i): [number, Track][] => (t.bus ? [[i, t]] : []))
      .map(([i, t]): Score['buses'][number] => {
        const from = tracks
          .filter(s => s.route.to?.to === t.name || s.route.sends.some(x => x.to === t.name))
          .map(s => s.name);
        return [
          i,
          from.length ? `← ${from.join('  ')}` : tr('nothing is sent here'),
          t.route.fx.map(f => f.def.name).join(' → '),
        ];
      });
    this.index = new Map(tracks.map((t, i) => [t.name, i]));
    chop.box.style.top = `${this.getTop(this.open) + this.lane}px`;
    this.fit();
    if (!had) this.list.querySelector('.trial')?.scrollIntoView({ block: 'nearest' });
  }

  /** 左の列を並べ直す。ボタンは作り直しになるので、焦点があれば、同じトラックの同じボタンへ戻す */
  private relist(rows: HTMLElement[]): void {
    const was = [...this.list.querySelectorAll('button')].find(b => b === document.activeElement);
    const ring = !!was?.matches(':focus-visible');
    const getKey = (b: HTMLButtonElement) => [b.closest('li')?.dataset.name, b.dataset.act, b.value].join('/');
    this.list.replaceChildren(...rows);
    if (!was) return;
    const same = [...this.list.querySelectorAll('button')].find(b => getKey(b) === getKey(was));
    same?.focus({ preventScroll: true, focusVisible: ring });
  }

  /** program の、もう調べた小節 */
  private getBars(program: Program): Map<number, Mark[]> {
    const known = this.cache.get(program);
    if (known) return known;
    const made = new Map<number, Mark[]>();
    this.cache.set(program, made);
    if (this.cache.size > 4) dropOldest(this.cache);
    return made;
  }
  private getBar(program: Program, c: number): Mark[] {
    const bars = this.getBars(program);
    const known = bars.get(c);
    if (known) return known;
    if (bars.size > 24) dropOldest(bars);
    const evs = c < 0 ? [] : program.listEvents(F(c), F(c + 1), { all: true, curves: false });
    const marks = evs.map(e => ({
      t: e.cycle.valueOf(),
      d: e.dur,
      midi: e.midi,
      track: e.track,
      on: e.on,
      vel: e.vel,
      drum: e.synth.name,
    }));
    bars.set(c, marks);
    return marks;
  }

  /** 横位置(画面の座標)にある小節 */
  getBarAt(x: number): number {
    const r = this.canvas.getBoundingClientRect();
    const n = this.shown.length;
    return this.shown[Math.max(0, Math.min(n - 1, Math.floor(((x - r.left) / r.width) * n)))] ?? 0;
  }

  /** getProgramAt(小節) がその小節で鳴る Program を返す。sound は鳴っている音の波形を答える関数(止まっていれば null)。
      loop は繰り返している小節 [始め, 終わり)、mark は譜面に示す範囲 */
  draw(
    now: number,
    sound: Wave | null,
    getProgramAt: (bar: number) => Program,
    loop: Loop | null = null,
    mark = loop,
  ): void {
    const { g, w, h, d, c: ink } = this;
    if (!w || w < 0) return;
    const key = sound ? '' : [now, loop, mark].join('/');
    if (key && key === this.drawn) return;
    const slots = w >= 760 ? 4 : w >= 480 ? 3 : 2;
    const px = w / slots;
    const bar = Math.floor(now);
    const foot = h - OUT;
    if (this.slots !== slots) {
      this.slots = slots;
      this.clear();
    }
    const cols = Math.round(px * d);
    if (sound) this.record(now, sound, slots, cols);
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    g.textBaseline = 'middle';
    // 小節の升は、繰り返しても動かさない。繰り返しの先に出る升には、次の回に鳴る小節を入れる
    const findAhead = (c: number, s: number) => c + ((s - (c % slots) + slots) % slots);
    const slotOf = (this.shown = Array.from({ length: slots }, (_, s) => {
      const c = findAhead(bar, s);
      return loop && c >= loop[1] ? findAhead(loop[0], s) : c;
    }));

    const seen = this.look(slotOf, getProgramAt, loop);
    const view: View = { now, sound, px, cols, mark, seen };
    slotOf.forEach((c, s) => this.drawColumn(c, s, getProgramAt(c), view));

    g.fillStyle = ink.line;
    for (let s = 1; s < slots; s++) g.fillRect(Math.round(s * px) - 1, 0, 3, h);
    g.fillRect(0, RULER - 1, w, 3);
    g.fillRect(0, foot - 1, w, 3);

    this.drawSources();
    g.fillStyle = ink.hot;
    g.fillRect(Math.round(((bar % slots) + now - bar) * px * d) / d, RULER, 4, h);
    if (this.open >= 0) this.drawStrip(view);
    this.drawn = key;
  }

  /** 見えている小節の音を集める */
  private look(shown: number[], getProgramAt: (bar: number) => Program, loop: Loop | null): Seen {
    const bars = new Map(
      shown.map((c): [number, Mark[]] => {
        const evs = (loop?.[0] === c ? [c] : [c - 1, c])
          .flatMap(k => this.getBar(getProgramAt(Math.max(0, k)), k))
          .filter(e => this.index.has(e.track) && e.t + e.d > c);
        return [c, evs];
      }),
    );
    const fresh = new Set<Mark>();
    for (const [c, evs] of bars) evs.push(...this.compare(c, evs, fresh));
    // 高さの範囲は、見えている小節の全体でそろえる
    const span = new Map<string, Span>();
    for (const e of [...bars.values()].flat()) {
      const s = span.get(e.track) ?? [Infinity, -Infinity];
      span.set(e.track, [Math.min(s[0], e.midi), Math.max(s[1], e.midi)]);
    }
    return { bars, span, fresh };
  }
  /** 案へ寄せている間は、新しく入る音を fresh に入れ、抜けた音を返す */
  private compare(c: number, evs: Mark[], fresh: Set<Mark>): Mark[] {
    const { was } = this;
    if (!was) return [];
    const getId = (e: Mark) => `${(e.t % 1).toFixed(4)}/${e.midi}`;
    const old = this.getBar(was.program, c).filter(e => e.track === was.name);
    const had = new Map(old.map(e => [getId(e), e]));
    const mine = evs.filter(e => e.track === was.name && e.t >= c);
    const has = new Set(mine.map(getId));
    for (const e of mine) if (had.get(getId(e))?.drum !== e.drum) fresh.add(e);
    return old.filter(e => !has.has(getId(e))).map(e => ({ ...e, gone: true }));
  }

  /** 小節一つ。左から s 番目の升に描く */
  private drawColumn(c: number, s: number, pg: Program, view: View): void {
    const { g, h, lane, c: ink } = this;
    const { now, px, mark, seen } = view;
    const bar = Math.floor(now);
    const left = Math.round(s * px);
    const held = !!mark && mark[0] <= c && c < mark[1];
    const dim = mark && !held ? 0.3 : 1;
    g.save();
    g.beginPath();
    g.rect(left, 0, px + 1, h);
    g.clip();
    this.drawRuler(c, left, px, pg, c === bar, held);
    g.fillStyle = ink.hair;
    for (let b = 1; b < pg.beats; b++) g.fillRect(Math.round(left + (b * px) / pg.beats), RULER, 1, h);
    for (let i = 0; i <= this.count; i++) g.fillRect(left, this.getTop(i), px + 1, 1);
    for (const e of seen.bars.get(c) ?? []) {
      const cell = { c, left, px, top: this.getTop(this.index.get(e.track) ?? 0), tall: lane, dim };
      this.drawNote(e, cell, view, { later: c < bar, fresh: seen.fresh.has(e) });
    }
    g.globalAlpha = dim;
    this.drawOutput(s, left, c === bar, view);
    g.restore();
  }
  /** 小節番号と場面の名前。here はいまの小節、held は選んだ範囲の中 */
  private drawRuler(c: number, left: number, px: number, pg: Program, here: boolean, held: boolean): void {
    const { g, h, c: ink } = this;
    if (here && ink.lit) {
      g.fillStyle = ink.lit;
      g.fillRect(left, 0, px + 1, h);
    } // いまの小節は、ガラスの奥から光を入れる
    if (here || held) {
      g.fillStyle = here ? ink.ink : ink.hot;
      g.fillRect(left, 0, px + 1, RULER);
    }
    if (here && held) {
      g.fillStyle = ink.hot;
      g.fillRect(left, RULER - 8, px + 1, 8);
    }
    g.fillStyle = here ? ink['on-ink'] : held ? ink['on-hot'] : ink.ink;
    g.font = "900 19px Archivo, 'Arial Black', sans-serif";
    g.fontStretch = 'expanded';
    g.fillText(String(c + 1), left + 12, RULER / 2 + (here && held ? -3 : 1));
    const scene = pg.getSceneAt(F(c));
    const n = g.measureText(String(c + 1)).width;
    g.fontStretch = 'normal';
    if (scene) {
      g.font = `600 15px ${FONT}`;
      g.fillText(scene, left + n + 24, RULER / 2 + (here && held ? -2 : 2));
    }
  }
  /** いちばん下の、出力の波形。いまの小節で鳴った所までを強い色にする */
  private drawOutput(s: number, left: number, here: boolean, { now, sound, px, cols }: View): void {
    const { g, h, trace, c: ink } = this;
    const mid = Math.round(h - OUT + OUT / 2) + 0.5;
    const step = px / cols;
    g.fillStyle = ink.hair;
    g.fillRect(left, mid - 0.5, px + 1, 1);
    if (trace?.cols !== cols) return;
    const from = s * cols;
    const to = here && sound ? from + Math.floor((now % 1) * cols) : from;
    this.drawWave(trace, from, to, left, step, mid, ink.hot);
    this.drawWave(trace, to, from + cols, left + (to - from) * step, step, mid, ink.soft);
  }
  /** バスの行に、どこから受け取っているかと、かけている fx を書く */
  private drawSources(): void {
    const { g, lane, c: ink } = this;
    g.font = `500 14px ${FONT}`;
    for (const [i, from, fx] of this.buses) {
      const text = fx ? `${from}   ${fx}` : from;
      const y = this.getTop(i);
      g.fillStyle = ink.plate || ink.field;
      g.fillRect(6, y + 2, g.measureText(text).width + 12, lane - 3); // 罫線が文字に重ならないように
      g.fillStyle = ink.ink;
      g.fillText(text, 12, y + lane / 2 + 1);
    }
  }

  /** 音 1 つ。later はくり返しの次の回に鳴る音、fresh は案へ寄せて新しく入った音 */
  private drawNote(
    e: Mark,
    { c, left, px, top, tall, dim }: Cell,
    { now, sound, seen }: View,
    { later = false, fresh = false } = {},
  ): void {
    const [lo, hi] = seen.span.get(e.track) ?? [0, 0];
    const { g, c: ink } = this;
    const x = left + 3 + (e.t - c) * px;
    const len = Math.max(5, e.d * px - 4);
    // 高さの動かないトラックは、棒の高さで強さを見せる
    const flat = hi - lo < 0.5;
    const nh = Math.round(
      flat ? tall * Math.min(0.8, 0.26 + e.vel * 0.34) : Math.max(5, Math.min(9, tall / (hi - lo + 2))),
    );
    const y = Math.round(top + (flat ? (tall - nh) / 2 : 5 + (1 - (e.midi - lo) / (hi - lo)) * (tall - 10 - nh)));
    g.globalAlpha = dim * (e.on ? 1 : 0.22);
    if (e.gone) {
      g.strokeStyle = ink.soft;
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, (flat ? Math.min(len, Math.max(8, px / 22)) : len) - 1, nh - 1);
      return;
    }
    g.fillStyle =
      !e.on || !sound || later || e.t > now
        ? fresh
          ? ink.hot
          : ink.ink
        : now < e.t + Math.max(e.d, 0.06)
          ? ink.hot
          : ink.trail;
    g.fillRect(x, y, flat ? Math.min(len, Math.max(8, px / 22)) : len, nh);
  }

  /** 開いた帯。いまの小節を、譜面の幅いっぱいに引き伸ばして見せる。断片の区切りと番号は、上に重なるボタンの側が描く */
  private drawStrip(view: View): void {
    const { now, sound, seen } = view;
    const { g, w, c: ink } = this;
    const top = this.getTop(this.open) + this.lane;
    const bar = Math.floor(now);
    g.fillStyle = ink.field;
    g.fillRect(0, top, w, STRIP);
    g.save();
    g.beginPath();
    g.rect(0, top, w, STRIP);
    g.clip();
    const cell = { c: bar, left: 0, px: w, top: top + 24, tall: STRIP - 28, dim: 1 };
    for (const e of seen.bars.get(bar) ?? []) if (this.index.get(e.track) === this.open) this.drawNote(e, cell, view);
    g.restore();
    g.globalAlpha = 1;
    g.fillStyle = ink.line;
    g.fillRect(0, top - 1, w, 3);
    g.fillRect(0, top + STRIP - 1, w, 3);
    if (sound) {
      g.fillStyle = ink.hot;
      g.fillRect(Math.round((now - bar) * w), top, 4, STRIP);
    }
  }
}
