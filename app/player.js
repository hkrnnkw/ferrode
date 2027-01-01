// 演奏の時計。音声の出口と Transport を持ち、少し先の音まで予約し続ける。
// 何を鳴らすか(Program)は渡されるだけで、曲の文字や画面のことは知らない。

import { Transport } from '../src/runtime/transport.js';
import { openAudio } from '../src/runtime/audio.js';

export class Player {
  /** hurry() は、動きをすぐ音にしたいときに true。onBroken(トラック, fx) は、発散した音を止めたとき */
  constructor({ hurry, onBroken }) {
    Object.assign(this, { hurry, onBroken, audio: null, transport: null, timer: 0, shown: [], samples: null });
    this.quiet = false; // 全体の音を消しているか。聞くための道具なので、曲の文字にも WAV にも関わらない
  }

  get playing() {
    return !!this.transport;
  }
  /** まだ捨てられない Program。いま鳴っているものと、これから替わるもの */
  get programs() {
    return this.transport?.parts.map(p => p.program) ?? [];
  }

  /* ---------- 始める・止める ---------- */

  async open() {
    this.audio ??= await openAudio(this.onBroken);
    this.audio.hush(this.quiet);
    await this.audio.ctx.resume();
  }
  start(program, loop) {
    const { ctx } = this.audio;
    this.transport = new Transport(program, ctx.sampleRate, ctx.currentTime + 0.12, loop);
    this.pump();
    this.timer = setInterval(() => this.pump(), 25);
  }
  stop() {
    clearInterval(this.timer);
    this.audio.send({ stop: true });
    this.transport = null;
    this.shown = [];
  }

  /** 演奏を program へ切り替える。戻り値は切り替わる小節。止まっていれば null */
  swap(program, when) {
    if (!this.transport) return null;
    const at = this.transport.swap(program, when);
    this.pump();
    return at;
  }
  setLoop(range) {
    this.transport?.setLoop(range);
    this.pump();
  }
  hush() {
    this.quiet = !this.quiet;
    this.audio?.hush(this.quiet);
  }

  /** 何秒先まで音を予約しておくか。隠れたタブではタイマーが間引かれるので、先の分まで予定しておく */
  get ahead() {
    if (document.hidden) return 1.6;
    if (this.audio.mode !== 'worklet') return 0.2;
    return this.hurry() ? 0.06 : 0.14;
  }
  pump() {
    if (!this.transport) return;
    const { msg, shown } = this.transport.schedule(this.audio.ctx.currentTime + this.ahead);
    if (msg.events.length || msg.defs.length) this.audio.send(msg);
    if (shown.length) this.shown.push(...shown);
  }

  /* ---------- 聞こえているもの ---------- */

  /** 音が耳に届くまでの遅れ(秒) */
  get lag() {
    return this.audio.ctx.outputLatency || this.audio.ctx.baseLatency || 0;
  }
  /** いま聞こえている位置(小節)。止まっていれば null */
  get position() {
    return this.transport && Math.max(0, this.transport.heard(this.audio.ctx.currentTime - this.lag).pos);
  }
  /** いま聞こえている Program、その音の波形、光らせる音 */
  hear() {
    const { lag } = this;
    const sec = this.audio.ctx.currentTime - lag;
    const { program } = this.transport.heard(sec);
    // 速い音でも点滅に見えないよう、印は少し長めに残す
    this.shown = this.shown.filter(e => e.sec + Math.max(0.22, Math.min(e.dur, 0.6)) > sec);
    return { program, wave: this.wave(lag, program.barSec), notes: this.shown.filter(e => e.sec <= sec) };
  }
  /** 音の波形。返す関数は、from 小節前から to 小節前までの [最小, 最大] を答える。古すぎて残っていなければ null */
  wave(late, barSec) {
    const { ctx, meter } = this.audio;
    const n = meter.fftSize;
    const x = (this.samples ??= new Float32Array(n));
    meter.getFloatTimeDomainData(x);
    const at = bars => Math.round(n - (late + bars * barSec) * ctx.sampleRate); // 耳に届くまでの遅れの分だけ前を読む
    return (from, to) => {
      const a = at(from);
      const b = Math.min(n, Math.max(a + 1, at(to)));
      if (a < 0 || a >= n) return null;
      let lo = x[a];
      let hi = lo;
      for (let i = a + 1; i < b; i++) {
        const v = x[i];
        if (v < lo) lo = v;
        else if (v > hi) hi = v;
      }
      return [lo, hi];
    };
  }
}
