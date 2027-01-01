// 演奏できる曲。時間の範囲を渡すと、その間に鳴る音と、動く値を返す

import { F } from '../core/fraction.js';
import * as P from '../core/pattern.js';
import { BUILTIN, NONE } from './modules.js';
import { TILT } from './route.js';
import { degreeToMidi, SCALES } from './scales.js';

const CONTROL_GRID = 96; // 動く fx の値を調べる細かさ(1 小節あたり)

export class Program {
  constructor() {
    this.tempo = 120;
    this.beats = 4;
    this.scale = { root: 60, steps: SCALES.major, name: 'c major' };
    this.echo = { time: 3 / 16, feedback: 0.45 };
    this.room = 0.65;
    this.master = 0.8;
    this.tracks = new Map();
    this.synths = new Map(BUILTIN.synths);
    this.fns = new Map(BUILTIN.fns);
    this.fx = new Map(BUILTIN.fx);
    this.order = [];
    this.scenes = new Map();
    this.song = null;
    this.songBars = 0;
    this.modules = NONE;
    this.own = null;
  }
  /** 1 小節の秒数 */
  get barSec() {
    return (60 / this.tempo) * this.beats;
  }

  /** 小節 c で鳴る場面の名前。song がなければ null */
  sceneAt(c) {
    return this.song ? (this.song.at(c)[0]?.v ?? '') : null;
  }

  audible(track, c) {
    if (track.mute || (this.anySolo && !track.solo)) return false;
    const s = this.sceneAt(c);
    return s === null || (this.scenes.get(s)?.has(track.name) ?? false);
  }

  /** 範囲 [b,e) で始まる音を、鳴らせる形で返す */
  events(b, e, { all = false, curves = true } = {}) {
    const out = [];
    for (const tr of this.tracks.values()) {
      for (const ev of tr.pattern.onsets(b, e)) {
        const on = this.audible(tr, ev.w.b);
        if (!on && !all) continue;
        const x = this.finish(tr, ev, on, curves);
        if (curves) this.lift(tr, x);
        out.push(x);
      }
    }
    return out;
  }

  /** tilt の明るい側では、音色の中のフィルターも一緒に開く。閉じたままだと、持ち上げる高い音がない */
  lift(tr, x) {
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
    const open = v => Math.min(16000, v * k);
    if (own !== undefined) x.p.cut ??= own;
    for (const n of ['cut', 'lpf'])
      if (x.p[n] !== undefined) x.p[n] = typeof x.p[n] === 'number' ? open(x.p[n]) : x.p[n].map(open);
  }

  finish(tr, ev, on, curves) {
    const c = ev.v;
    const p = {};
    if (curves)
      for (const [k, { arg, b, e }] of Object.entries(c.p ?? {})) {
        const v = P.curve(arg, b, e);
        if (v !== undefined) p[k] = v;
      }
    const midi = (c.note ?? degreeToMidi(c.deg ?? 0, c.scale ?? this.scale)) + (c.semi ?? 0) + 12 * (c.oct ?? 0);
    const len = Array.isArray(p.len) ? p.len[0] : (p.len ?? 1);
    const synth = tr.synths.get(c.sound ?? 'pluck') ?? BUILTIN.synths.get('pluck');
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
  get controls() {
    return (this._controls ??= [...this.tracks.values()]
      .flatMap(({ name, route }) => [
        [name, 'level', null, route.level],
        ...route.sends.map(s => [name, `send:${s.to}`, null, s.amount]),
        ...route.fx.flatMap(f => [
          [name, f.key, null, f.mix],
          ...Object.entries(f.params).map(([k, v]) => [name, f.key, k, v]),
        ]),
      ])
      .filter(c => typeof c[3] !== 'number' && !(c[1] === 'level' && this.tracks.get(c[0]).mute)));
  }

  /** 範囲 [b,e) で fx などの値が変わる時刻と値 */
  automation(b, e) {
    const out = [];
    if (!this.controls.length) return out;
    for (let k = Math.ceil(b.valueOf() * CONTROL_GRID - 1e-9); k < e.valueOf() * CONTROL_GRID - 1e-9; k++) {
      const c = F(k, CONTROL_GRID);
      const was = F(k - 1, CONTROL_GRID);
      for (const [track, slot, name, p] of this.controls) {
        const v = p.at(c)[0]?.v;
        if (v !== undefined && (k === 0 || v !== p.at(was)[0]?.v)) out.push({ cycle: c, track, slot, name, v });
      }
    }
    return out;
  }

  /** 小節 c から始めるときの、エンジンの設定一式 */
  config(c = F(0)) {
    const now = (v, d) => (typeof v === 'number' ? v : (v.at(c)[0]?.v ?? d));
    const channels = this.order
      .map(n => this.tracks.get(n))
      .map(({ name, route, mute, bus }) => ({
        name,
        to: route.to?.to ?? null,
        hush: !bus && (mute || (this.anySolo && !this.tracks.get(name).solo)),
        level: bus && mute ? 0 : now(route.level, 1),
        sends: route.sends.map(s => ({ to: s.to, amount: now(s.amount, 0) })),
        fx: route.fx.map(f => ({
          key: f.key,
          def: f.def,
          mix: now(f.mix, 1),
          params: Object.fromEntries(f.def.params.map(p => [p.name, now(f.params[p.name], p.value)])),
        })),
      }));
    const ducks = {};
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
