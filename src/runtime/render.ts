// 音声ファイルへの書き出し。演奏と同じ Transport と Engine を、待ち時間なしで回す。

import { Engine } from '../dsp/engine.ts';
import { BLOCK } from '../dsp/synth.ts';
import type { OnBroken } from '../dsp/protocol.ts';
import type { OnFull, Program } from '../lang/program.ts';
import { Transport } from './transport.ts';

export interface Stereo {
  left: Float32Array;
  right: Float32Array;
}
interface Options {
  bars: number;
  sampleRate?: number;
  /** 曲の後に残す秒数。省くと、余韻が消えるまで(2〜12 秒)待つ */
  tail?: number | null;
  onBroken?: OnBroken | null;
  onFull?: OnFull | null;
}

const LONGEST = 12; // 余韻を待つ秒数の上限

/**
 * 少しずつ計算する。yield のたびに進み具合(0〜1)を返し、最後に { left, right } を返す
 */
export function* renderSteps(
  program: Program,
  { bars, sampleRate = 48000, tail = null, onBroken = null, onFull = null }: Options,
): Generator<number, Stereo, void> {
  const engine = new Engine(sampleRate);
  const transport = new Transport(program, sampleRate);
  engine.onBroken = onBroken;
  transport.onFull = onFull;
  const body = bars * program.barSec;
  const least = Math.ceil((body + (tail ?? 2)) * sampleRate);
  const total = tail === null ? Math.ceil((body + LONGEST) * sampleRate) : least;
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  /** i の手前から to まで、ほとんど音がないか。余韻が残っていれば、すぐに見つかる */
  const isSilent = (i: number, to: number): boolean => {
    for (let j = to - 1; j >= i - sampleRate * 0.5; j--)
      if (Math.abs(left[j]) + Math.abs(right[j]) > 3e-4) return false;
    return true;
  };
  /** 最後まで計算し、余韻が消えていればそこで終える。戻り値は終わりの位置 */
  const fill = function* (): Generator<number, number, void> {
    for (let i = 0, k = 0; i < total; i += BLOCK, k++) {
      if (k % 64 === 0) {
        engine.receive(transport.schedule(Math.min(body, (i + BLOCK * 65) / sampleRate)).msg);
        yield i / total;
      }
      const n = Math.min(BLOCK, total - i);
      engine.process(left.subarray(i, i + n), right.subarray(i, i + n), n);
      if (tail === null && i >= least && isSilent(i, i + n)) return i;
    }
    return total;
  };
  const end = yield* fill();
  // 待っても消えない余韻は、最後の 2 秒で絞る
  if (tail === null && end === total)
    for (let j = 0, n = Math.min(total, sampleRate * 2); j < n; j++) {
      const g = j / n;
      left[total - 1 - j] *= g;
      right[total - 1 - j] *= g;
    }
  return end === total ? { left, right } : { left: left.slice(0, end), right: right.slice(0, end) };
}

export function render(program: Program, options: Options): Stereo {
  const it = renderSteps(program, options);
  for (;;) {
    const s = it.next();
    if (s.done) return s.value;
  }
}

/** 16bit ステレオの WAV */
export function encodeWav({ left, right }: Stereo, sampleRate = 48000): Uint8Array<ArrayBuffer> {
  const n = left.length;
  const buf = new ArrayBuffer(44 + n * 4);
  const v = new DataView(buf);
  const writeText = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  writeText(0, 'RIFF');
  v.setUint32(4, 36 + n * 4, true);
  writeText(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  writeText(36, 'data');
  v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, left[i])) * 32767, true);
    v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, right[i])) * 32767, true);
  }
  return new Uint8Array(buf);
}
