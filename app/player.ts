// 演奏の時計。音声の出口と Transport を持ち、少し先の音まで予約し続ける。
// 何を鳴らすか(Program)は渡されるだけで、曲の文字や画面のことは知らない。

import type { Fraction } from '../src/core/fraction.ts';
import type { OnBroken } from '../src/dsp/protocol.ts';
import type { OnFull, Program } from '../src/lang/program.ts';
import { type Loop, type Shown, Transport } from '../src/runtime/transport.ts';
import { type Audio, openAudio } from '../src/runtime/audio.ts';

/** from 小節前から to 小節前までの波形の [最小, 最大]。古すぎて残っていなければ null */
export type Wave = (from: number, to: number) => [lo: number, hi: number] | null;
/** いま聞こえているもの。notes は光らせる音 */
export interface Hearing {
  program: Program;
  wave: Wave;
  notes: Shown[];
}
interface Hooks {
  /** 動きをすぐ音にしたいときに true */
  shouldHurry: () => boolean;
  /** 発散した音を止めたとき */
  onBroken: OnBroken;
  /** 音が多すぎて、鳴らさない小節に来たとき */
  onFull: OnFull;
  /** 演奏の途中で、音声エンジンが例外で止まったとき。演奏はもう止めてある */
  onDead: () => void;
}

export class Player {
  private readonly hooks: Hooks;
  private audio: Audio | null = null;
  /** 音声の出口を作っている途中か、作り終えたもの。何度呼ばれても一つだけ作る */
  private making: Promise<Audio> | null = null;
  transport: Transport | null = null;
  private timer = 0;
  private shown: Shown[] = [];
  private samples: Float32Array<ArrayBuffer> | null = null;
  /** 全体の音を消しているか。聞くための道具なので、曲の文字にも WAV にも関わらない */
  quiet = false;
  constructor(hooks: Hooks) {
    this.hooks = hooks;
  }

  /** 開いた後の、音声の出口 */
  private get out(): Audio {
    if (!this.audio) throw new Error('Audio is not open yet');
    return this.audio;
  }
  get playing(): boolean {
    return !!this.transport;
  }
  /** まだ捨てられない Program。いま鳴っているものと、これから替わるもの */
  get programs(): Program[] {
    return this.transport?.parts.map(p => p.program) ?? [];
  }

  /* ---------- 始める・止める ---------- */

  async open(): Promise<void> {
    const making = (this.making ??= openAudio({ onBroken: this.hooks.onBroken, onDead: () => this.die() }).catch(e => {
      this.making = null; // 次に押したときに、作り直す
      throw e;
    }));
    const audio = await making;
    await audio.ctx.resume();
    if (this.making !== making) throw new Error('The audio engine stopped'); // 待つ間に die で捨てた
    audio.hush(this.quiet);
    this.audio = audio;
  }
  /** 止まったエンジンを捨てる。次に再生を押すと、新しく作る */
  private die(): void {
    const { playing } = this;
    if (playing) this.stop();
    void this.making?.then(a => a.ctx.close()).catch(e => console.warn(e));
    this.audio = this.making = null;
    if (playing) this.hooks.onDead();
  }
  start(program: Program, loop: Loop | null): void {
    const { ctx } = this.out;
    this.transport = new Transport(program, ctx.sampleRate, ctx.currentTime + 0.12, loop);
    this.transport.onFull = this.hooks.onFull;
    this.pump();
    this.timer = window.setInterval(() => this.pump(), 25);
  }
  stop(): void {
    clearInterval(this.timer);
    this.out.send({ stop: true });
    this.transport = null;
    this.shown = [];
  }

  /** 演奏を program へ切り替える。戻り値は切り替わる小節。止まっていれば null */
  swap(program: Program, when: 'bar' | 'now'): Fraction | null {
    if (!this.transport) return null;
    const at = this.transport.swap(program, when);
    this.pump();
    return at;
  }
  setLoop(range: Loop | null): void {
    this.transport?.setLoop(range);
    this.pump();
  }
  hush(): void {
    this.quiet = !this.quiet;
    this.audio?.hush(this.quiet);
  }

  /** 何秒先まで音を予約しておくか。隠れたタブではタイマーが間引かれるので、先の分まで予定しておく */
  private get ahead(): number {
    if (document.hidden) return 1.6;
    if (this.out.mode !== 'worklet') return 0.2;
    return this.hooks.shouldHurry() ? 0.06 : 0.14;
  }
  pump(): void {
    if (!this.transport) return;
    const { msg, shown } = this.transport.schedule(this.out.ctx.currentTime + this.ahead);
    if (msg.events.length || msg.defs.length) this.out.send(msg);
    if (shown.length) this.shown.push(...shown);
  }

  /* ---------- 聞こえているもの ---------- */

  /** 音が耳に届くまでの遅れ(秒) */
  private get lag(): number {
    return this.out.ctx.outputLatency || this.out.ctx.baseLatency || 0;
  }
  /** いま聞こえている位置(小節)。止まっていれば null */
  get position(): number | null {
    return this.transport && this.transport.getHeard(this.out.ctx.currentTime - this.lag).pos;
  }
  /** いま聞こえているもの。止まっていれば null */
  hear(): Hearing | null {
    if (!this.transport) return null;
    const { lag } = this;
    const sec = this.out.ctx.currentTime - lag;
    const { program } = this.transport.getHeard(sec);
    // 速い音でも点滅に見えないよう、印は少し長めに残す
    this.shown = this.shown.filter(e => e.sec + Math.max(0.22, Math.min(e.dur, 0.6)) > sec);
    return { program, wave: this.getWave(lag, program.barSec), notes: this.shown.filter(e => e.sec <= sec) };
  }
  /** いまの音の波形 */
  private getWave(late: number, barSec: number): Wave {
    const { ctx, meter } = this.out;
    const n = meter.fftSize;
    const x = (this.samples ??= new Float32Array(n));
    meter.getFloatTimeDomainData(x);
    const toSample = (bars: number) => Math.round(n - (late + bars * barSec) * ctx.sampleRate); // 耳に届くまでの遅れの分だけ前を読む
    return (from, to) => {
      const a = toSample(from);
      const b = Math.min(n, Math.max(a + 1, toSample(to)));
      if (a < 0 || a >= n) return null;
      const heard = x.subarray(a, b);
      return [heard.reduce((m, v) => (v < m ? v : m)), heard.reduce((m, v) => (v > m ? v : m))];
    };
  }
}
