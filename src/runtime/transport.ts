// 演奏の進行役。小節の時間と秒を結び付け、Program の差し替えと小節の繰り返しを継ぎ目なく行う。
// ブラウザでの演奏にも、WAV への書き出しにも同じものを使う。
//
// 時間は二つある。cycle は演奏を始めてから進んだ小節数で、戻らない。
// 位置(from, posAt)は曲の中の小節で、繰り返しの終わりに来ると頭へ戻る。

import { type Fraction, F, min } from '../core/fraction.ts';
import type { Loc } from '../core/pattern.ts';
import type { Def, EngineEvent } from '../dsp/protocol.ts';
import type { OnFull, Program } from '../lang/program.ts';

/** 繰り返す小節 [始め, 終わり) */
export type Loop = [from: number, to: number];
/** program を鳴らしている区間。曲の中の位置 from から始まる */
interface Part {
  program: Program;
  cycle: Fraction;
  from: Fraction;
  loop: Loop | null;
  sec: number;
  /** まだ設定をエンジンへ送っていない */
  fresh: boolean;
}
/** 表示用の出来事 */
export interface Shown {
  sec: number;
  dur: number;
  track: string;
  loc: Loc[];
  program: Program;
}

const GRID = 960; // 予定を区切る細かさ(1 小節あたり)
const isInside = (loop: Loop | null, m: Fraction) => !loop || (F(loop[0]).le(m) && m.lt(F(loop[1])));
const roundUp = (c: Fraction) => {
  const f = c.floor();
  return f.eq(c) ? c : f.add(F(1));
};

export class Transport {
  readonly sr: number;
  loop: Loop | null;
  parts: Part[];
  /** ここまで予定した cycle */
  cursor: Fraction;
  /** エンジンへ送った音色の id */
  private sent: Set<string>;
  onFull: OnFull | null = null;

  /** loop は繰り返す小節 [始め, 終わり)。null なら先へ進み続ける */
  constructor(program: Program, sampleRate: number, startSec = 0, loop: Loop | null = null) {
    this.sr = sampleRate;
    this.loop = loop;
    this.parts = [{ program, cycle: F(0), from: F(loop?.[0] ?? 0), loop, sec: startSec, fresh: true }];
    this.cursor = F(0);
    this.sent = new Set<string>();
  }

  get current(): Part {
    return this.parts[this.parts.length - 1];
  }

  getSecAt(c: Fraction, part = this.getPartAt(c)): number {
    return part.sec + c.sub(part.cycle).valueOf() * part.program.barSec;
  }
  private getPartAt(c: Fraction): Part {
    for (let i = this.parts.length - 1; i > 0; i--) if (this.parts[i].cycle.le(c)) return this.parts[i];
    return this.parts[0];
  }
  /** cycle が曲の何小節目にあたるか */
  getPos(c: Fraction, part = this.getPartAt(c)): Fraction {
    const m = part.from.add(c.sub(part.cycle));
    if (!part.loop || m.lt(F(part.loop[1]))) return m;
    const a = F(part.loop[0]);
    const n = F(part.loop[1] - part.loop[0]);
    const d = m.sub(a);
    return a.add(d.sub(d.div(n).floor().mul(n)));
  }

  /** 時刻 sec に鳴っている Program と、曲の中の位置。音がまだ届いていないうちは、始める位置 */
  getHeard(sec: number): { program: Program; pos: number } {
    const p = this.parts.findLast(q => q.sec <= sec) ?? this.parts[0];
    const along = p.from.valueOf() + Math.max(0, sec - p.sec) / p.program.barSec;
    const pos = p.loop && along >= p.loop[1] ? p.loop[0] + ((along - p.loop[0]) % (p.loop[1] - p.loop[0])) : along;
    return { program: p.program, pos };
  }

  /** まだ始まっていない部分を取り除いて、その始まりと Program を返す */
  private recall(): { at: Fraction | null; program: Program } {
    const cut: Fraction[] = [];
    const program = this.current.program;
    while (this.parts.length > 1 && this.cursor.le(this.current.cycle)) {
      cut.push(this.current.cycle);
      this.parts.pop();
    }
    return { at: cut.at(-1) ?? null, program };
  }

  /** at から program を鳴らす。繰り返しの外にいれば、次の小節の頭で繰り返しの頭へ移る */
  private place(program: Program, at: Fraction): Part {
    const part: Part = {
      program,
      cycle: at,
      from: this.getPos(at, this.current),
      loop: this.loop,
      sec: this.getSecAt(at, this.current),
      fresh: true,
    };
    const ok = isInside(this.loop, part.from);
    const head = at.floor().eq(at);
    if (!ok && this.loop) {
      if (head) part.from = F(this.loop[0]);
      else part.loop = this.current.loop;
    }
    this.parts.push(part);
    if (!ok && !head) this.place(program, roundUp(at));
    if (this.parts.length > 16) this.parts.shift();
    return part;
  }

  /** when: 'bar' = 次の小節の頭、'now' = 予定済みの分が終わりしだい。戻り値は、差し替わる位置 */
  swap(program: Program, when: 'bar' | 'now' = 'bar'): Fraction {
    const want = when === 'bar' ? roundUp(this.cursor) : this.cursor;
    const old = this.recall();
    return this.place(program, old.at?.lt(want) ? old.at : want).from;
  }

  /** 演奏したまま、繰り返しを変える。いまの小節が範囲の中なら、音はそのまま続く */
  setLoop(loop: Loop | null): void {
    this.loop = loop;
    const old = this.recall();
    const here = this.current;
    const at = this.cursor;
    if (!isInside(loop, this.getPos(at, here))) {
      this.place(old.at ? old.program : here.program, roundUp(at));
      return;
    }
    const { fresh } = here;
    this.place(here.program, at).fresh = fresh;
    if (old.at) this.place(old.program, old.at);
  }

  /** 時刻 until(秒)までの予定を作る。戻り値は音声エンジンへ渡すメッセージと、表示用の出来事 */
  schedule(until: number): { msg: { defs: Def[]; events: EngineEvent[] }; shown: Shown[] } {
    const msg: { defs: Def[]; events: EngineEvent[] } = { defs: [], events: [] };
    const shown: Shown[] = [];
    for (;;) {
      const i = this.parts.indexOf(this.getPartAt(this.cursor));
      const part = this.parts[i];
      const next = this.parts[i + 1];
      const { program, loop } = part;
      const reach = F(Math.floor((part.cycle.valueOf() + (until - part.sec) / program.barSec) * GRID), GRID);
      const to = next ? min(reach, next.cycle) : reach;
      do {
        const m = this.getPos(this.cursor, part);
        const toCycle = (c: Fraction) => this.cursor.add(c.sub(m)); // 曲の中の位置から cycle へ
        const wrapped = loop && this.cursor.lt(to) && part.cycle.lt(this.cursor) && m.eq(F(loop[0]));
        if (part.fresh || wrapped) {
          // 頭へ戻る所では、動く値と小節の位置も頭のものに戻す
          part.fresh = false;
          msg.events.push({ at: Math.round(this.getSecAt(this.cursor, part) * this.sr), cfg: program.getConfig(m) });
        }
        if (!this.cursor.lt(to)) break;
        const end = loop ? min(to, toCycle(F(loop[1]))) : to;
        const stop = m.add(end.sub(this.cursor));
        for (const ev of program.listEvents(m, stop, { onFull: this.onFull })) {
          if (!this.sent.has(ev.synth.id)) {
            this.sent.add(ev.synth.id);
            msg.defs.push(ev.synth);
          }
          const sec = this.getSecAt(toCycle(ev.cycle), part);
          const dur = ev.dur * program.barSec;
          msg.events.push({
            at: Math.round(sec * this.sr),
            dur,
            track: ev.track,
            synth: ev.synth.id,
            freq: ev.freq,
            vel: ev.vel,
            p: ev.p,
          });
          shown.push({ sec, dur, track: ev.track, loc: ev.loc, program });
        }
        for (const a of program.listAutomation(m, stop))
          msg.events.push({
            at: Math.round(this.getSecAt(toCycle(a.cycle), part) * this.sr),
            track: a.track,
            auto: { slot: a.slot, name: a.name, v: a.v },
          });
        this.cursor = end;
      } while (this.cursor.lt(to));
      if (!(next && this.cursor.eq(next.cycle))) return { msg, shown };
    }
  }
}
