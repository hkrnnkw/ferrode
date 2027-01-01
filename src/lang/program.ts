// 演奏できる曲。時間の範囲を渡すと、その間に鳴る音と、動く値を返す

import { type Fraction, F, max, min, ONE } from '../core/fraction.ts';
import { meter } from '../core/meter.ts';
import * as P from '../core/pattern.ts';
import type { ChannelSpec, Config, Curve, Def, DuckSpec } from '../dsp/protocol.ts';
import type { Tone } from './build.ts';
import { MOST, WHOLE, WORK, count } from './load.ts';
import { type Own, type Scope, BUILTIN, Modules } from './modules.ts';
import { TILT } from './route.ts';
import { type Scale, degreeToMidi, SCALES } from './scales.ts';
import type { At } from './syntax.ts';

/** トラックにかけた fx 1 つ。key は、書き換えても同じ fx だと分かるための名前 */
export interface Fx {
  key: string;
  def: Def;
  mix: P.Amount;
  params: Record<string, P.Amount>;
}
/** 送り先。at はそれを書いた所 */
export interface Link {
  to: string;
  at: At;
}
/** トラックの音の通り道 */
export interface Route {
  fx: Fx[];
  sends: (Link & { amount: P.Amount })[];
  to: Link | null;
  level: P.Amount;
  duck: DuckSpec | null;
}
export interface Track {
  name: string;
  pattern: P.Pattern<Tone>;
  mute: boolean;
  solo: boolean;
  bus: boolean;
  route: Route;
  synths: Map<string, Def>;
  /** 書き損じの間、前の版を鳴らしている */
  stale: boolean;
}

/** 鳴らせる形にした音 */
export interface Sounding {
  track: string;
  /** 消音や scene で止められていない */
  on: boolean;
  cycle: Fraction;
  /** 小節を 1 とした長さ */
  dur: number;
  synth: Def;
  midi: number;
  freq: number;
  vel: number;
  p: Record<string, Curve | undefined>;
  loc: P.Loc[];
}
/** 動く値。[トラック名, 場所, 引数名, パターン] */
type Control = [track: string, slot: string, name: string | null, value: P.Amount];
type Moving = [track: string, slot: string, name: string | null, value: P.Pattern<number>];

/** 音が多すぎて鳴らせない所に来たときに、トラックの名前を渡す */
export type OnFull = (track: string) => void;

const CONTROL_GRID = 96; // 動く fx の値を調べる細かさ(1 小節あたり)

export class Program {
  tempo = 120;
  beats = 4;
  scale: Scale = { root: 60, steps: SCALES.major, name: 'c major' };
  echo = { time: 3 / 16, feedback: 0.45 };
  room = 0.65;
  master = 0.8;
  tracks = new Map<string, Track>();
  synths: Scope['synths'] = new Map(BUILTIN.synths);
  fns: Scope['fns'] = new Map(BUILTIN.fns);
  fx: Scope['fx'] = new Map(BUILTIN.fx);
  /** トラックに書けるパラメータの名前 */
  params = new Set<string>();
  /** 送り元が送り先より前に来る順の、トラックの名前 */
  order: string[] = [];
  scenes = new Map<string, Set<string>>();
  song: P.Pattern<string> | null = null;
  songBars = 0;
  modules = new Modules();
  own: Own | null = null;
  anySolo = false;
  private moving?: Moving[];
  /** 計算しきれなかった所。「トラック名 小節」と、動く値そのもの。もう一度は試さない */
  private over = { bars: new Set<string>(), controls: new Set<Moving>() };

  /** 1 小節の秒数 */
  get barSec(): number {
    return (60 / this.tempo) * this.beats;
  }

  /** name のトラックだけが鳴る写し。ミックスの設定は外す */
  alone(name: string): Program {
    const track = this.tracks.get(name);
    const copy: Program = Object.assign(new Program(), this);
    copy.moving = undefined;
    copy.over = { bars: new Set(), controls: new Set() };
    copy.song = null;
    copy.anySolo = false;
    copy.order = [name];
    copy.tracks = new Map();
    if (track) {
      const route = { ...track.route, to: null, sends: [], duck: null };
      copy.tracks.set(name, { ...track, mute: false, solo: false, route });
    }
    return copy;
  }

  /** 小節 c で鳴る場面の名前。song がなければ null */
  sceneAt(c: Fraction): string | null {
    return this.song ? (this.song.at(c)[0]?.v ?? '') : null;
  }

  audible(track: Track, c: Fraction): boolean {
    if (track.mute || (this.anySolo && !track.solo)) return false;
    const s = this.sceneAt(c);
    return s === null || (this.scenes.get(s)?.has(track.name) ?? false);
  }

  /** 範囲 [b,e) で始まる音を、鳴らせる形で返す */
  events(
    b: Fraction,
    e: Fraction,
    { all = false, curves = true, onFull = null }: { all?: boolean; curves?: boolean; onFull?: OnFull | null } = {},
  ): Sounding[] {
    const out: Sounding[] = [];
    const bars = Math.ceil(e.sub(b.floor()).valueOf());
    meter.within(WHOLE * bars, () => {
      for (const tr of this.tracks.values()) {
        const made = this.starts(
          tr,
          b,
          e,
          ev => {
            const on = this.audible(tr, ev.w.b);
            if (!on && !all) return null;
            const x = this.finish(tr, ev, on, curves);
            if (curves) this.lift(tr, x);
            return x;
          },
          onFull,
        );
        for (const x of made) out.push(x);
      }
    });
    return out;
  }

  /** トラックの範囲 [b,e) で始まる音に f をかける。null は除く。音が多すぎる小節は、丸ごと休みにする */
  starts<T>(tr: Track, b: Fraction, e: Fraction, f: (ev: P.Note<Tone>) => T | null, onFull: OnFull | null = null): T[] {
    const out: T[] = [];
    for (let c = b.floor(); c.lt(e); c = c.add(ONE)) {
      const spot = `${tr.name} ${c}`;
      const made: T[] = [];
      const ok =
        !this.over.bars.has(spot) &&
        count(tr.pattern, c) <= MOST &&
        meter.within(WHOLE, () => {
          for (const ev of tr.pattern.onsets(max(b, c), min(c.add(ONE), e))) {
            const x = f(ev);
            if (x !== null) made.push(x);
          }
        });
      if (ok) for (const x of made) out.push(x);
      else {
        this.over.bars.add(spot);
        if (this.audible(tr, c)) onFull?.(tr.name);
      }
    }
    return out;
  }

  /** tilt の明るい側では、音色の中のフィルターも一緒に開く。閉じたままだと、持ち上げる高い音がない */
  private lift(tr: Track, x: Sounding): void {
    const up = tr.route.fx.reduce(
      (a, f) =>
        f.def === TILT
          ? a + (typeof f.params.amount === 'number' ? f.params.amount : (f.params.amount.at(x.cycle)[0]?.v ?? 0))
          : a,
      0,
    );
    if (!(up > 0)) return;
    const k = 2 ** (Math.min(1, up) * 2.5);
    const own = x.synth.params.find(p => p.name === 'cut')?.value;
    const open = (v: number) => Math.min(16000, v * k);
    if (own !== undefined) x.p.cut ??= own;
    for (const n of ['cut', 'lpf']) {
      const v = x.p[n];
      if (v !== undefined) x.p[n] = typeof v === 'number' ? open(v) : v.map(open);
    }
  }

  finish(tr: Track, ev: P.Note<Tone>, on: boolean, curves: boolean): Sounding {
    const c = ev.v;
    const p: Sounding['p'] = {};
    if (curves)
      for (const [k, { arg, b, e }] of Object.entries(c.p ?? {})) {
        const v = P.curve(arg, b, e);
        if (v !== undefined) p[k] = v;
      }
    const midi = (c.note ?? degreeToMidi(c.deg ?? 0, c.scale ?? this.scale)) + (c.semi ?? 0) + 12 * (c.oct ?? 0);
    const len = Array.isArray(p.len) ? p.len[0] : (p.len ?? 1);
    const synth = tr.synths.get(c.sound ?? 'pluck') ?? (BUILTIN.synths.get('pluck') as Def);
    return {
      track: tr.name,
      on,
      cycle: ev.w.b,
      dur: Math.max(0.001, ev.w.e.sub(ev.w.b).valueOf() * Math.max(0.01, len)),
      synth,
      midi,
      freq: Math.min(18000, 440 * 2 ** ((midi - 69) / 12)),
      vel: c.vel ?? 1,
      p,
      loc: ev.loc,
    };
  }

  /** 動く値の一覧 [トラック名, 場所, 引数名, パターン] */
  get controls(): Moving[] {
    return (this.moving ??= [...this.tracks.values()]
      .flatMap(({ name, route, mute }): Control[] => [
        ...(mute ? [] : [[name, 'level', null, route.level] satisfies Control]),
        ...route.sends.map((s): Control => [name, `send:${s.to}`, null, s.amount]),
        ...route.fx.flatMap((f): Control[] => [
          [name, f.key, null, f.mix],
          ...Object.entries(f.params).map(([k, v]): Control => [name, f.key, k, v]),
        ]),
      ])
      .filter((c): c is Moving => typeof c[3] !== 'number'));
  }

  /** 範囲 [b,e) で fx などの値が変わる時刻と値。計算しきれない値は、そこから動かさない */
  automation(
    b: Fraction,
    e: Fraction,
  ): { cycle: Fraction; track: string; slot: string; name: string | null; v: number }[] {
    const out: ReturnType<Program['automation']> = [];
    const first = Math.ceil(b.valueOf() * CONTROL_GRID - 1e-9);
    const end = e.valueOf() * CONTROL_GRID - 1e-9;
    meter.within(WHOLE, () => {
      for (const control of this.controls) {
        const [track, slot, name, p] = control;
        if (this.over.controls.has(control)) continue;
        const ok = meter.within(WORK, () => {
          for (let k = first; k < end; k++) {
            const cycle = F(k, CONTROL_GRID);
            const v = p.at(cycle)[0]?.v;
            if (v !== undefined && (k === 0 || v !== p.at(F(k - 1, CONTROL_GRID))[0]?.v))
              out.push({ cycle, track, slot, name, v });
          }
        });
        if (!ok) this.over.controls.add(control);
      }
    });
    return out.sort((x, y) => x.cycle.valueOf() - y.cycle.valueOf());
  }

  /** 小節 c から始めるときの、エンジンの設定一式 */
  config(c = F(0)): Config {
    const now = (v: P.Amount, d: number) => {
      if (typeof v === 'number') return v;
      const found: number[] = [];
      meter.within(WORK, () => found.push(v.at(c)[0]?.v ?? d));
      return found[0] ?? d;
    };
    const channels = this.order
      .flatMap(n => this.tracks.get(n) ?? [])
      .map(({ name, route, mute, solo, bus }): ChannelSpec => ({
        name,
        to: route.to?.to ?? null,
        hush: !bus && (mute || (this.anySolo && !solo)),
        level: bus && mute ? 0 : now(route.level, 1),
        sends: route.sends.map(s => ({ to: s.to, amount: now(s.amount, 0) })),
        fx: route.fx.map(f => ({
          key: f.key,
          def: f.def,
          mix: now(f.mix, 1),
          params: Object.fromEntries(f.def.params.map(p => [p.name, now(f.params[p.name], p.value)])),
        })),
      }));
    const ducks: Config['ducks'] = {};
    for (const t of this.tracks.values()) if (t.route.duck) ducks[t.name] = t.route.duck;
    return {
      echoTime: this.echo.time * this.barSec * (4 / this.beats),
      echoFeedback: this.echo.feedback,
      room: this.room,
      master: this.master,
      ducks,
      channels,
      bar: this.barSec,
      beat: 60 / this.tempo,
      pos: c.valueOf(),
    };
  }
}
