// 手元への保存。WAV は、演奏を止めずに、画面を固めない大きさに分けて計算する。

import type { OnBroken } from '../src/dsp/protocol.ts';
import type { OnFull, Program } from '../src/lang/program.ts';
import { renderSteps, encodeWav } from '../src/runtime/render.ts';
import { type Bytes, zip } from '../src/runtime/zip.ts';
import { type Downloads, getCode, getMessage } from './claude.ts';
import { runPaced } from './pace.ts';

const RATE = 44100;
const SLICE = 30; // これだけ計算したら画面に譲る(ミリ秒)

interface Hooks {
  /** claude.ai のページでの保存先。手元で動かしていれば null */
  downloads: Downloads | null;
  say: (text: string) => void;
  onBroken: OnBroken;
  onFull: OnFull;
}

/** onProgress(0〜1) は、画面に譲るたびに呼ばれる */
async function renderWav(program: Program, bars: number, { onBroken, onFull }: Hooks, onProgress: (k: number) => void) {
  const steps = renderSteps(program, { bars, sampleRate: RATE, onBroken, onFull });
  return encodeWav(await runPaced(steps, SLICE, onProgress), RATE);
}

function saveHere(name: string, data: Blob): void {
  const href = URL.createObjectURL(data);
  Object.assign(document.createElement('a'), { href, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}
const makeZipBlob = (parts: Bytes[]) => new Blob(parts, { type: 'application/zip' });

/** ZIP になる断片を、ファイルとして保存する */
export async function exportZip(parts: Bytes[], { downloads, say }: Pick<Hooks, 'downloads' | 'say'>): Promise<void> {
  const name = 'ferrode-files.zip';
  try {
    if (downloads) await downloads.save({ filename: name, data: makeZipBlob(parts) });
    else saveHere(name, makeZipBlob(parts));
    say(`Saved every file to ${name}`);
  } catch (e) {
    say(getCode(e) === 'declined' ? 'Export cancelled' : `Export failed: ${getMessage(e)}`);
  }
}

export async function exportWav(program: Program, hooks: Hooks): Promise<void> {
  const { downloads, say } = hooks;
  const bars = program.songBars || 8;
  try {
    const wav = await renderWav(program, bars, hooks, k => say(`Exporting ${bars} bars ${Math.round(k * 100)}%`));
    // claude.ai のページは .wav を渡せないので、ZIP に包む
    if (downloads) await downloads.save({ filename: 'ferrode.zip', data: makeZipBlob(zip([['ferrode.wav', wav]])) });
    else saveHere('ferrode.wav', new Blob([wav], { type: 'audio/wav' }));
    say(`Exported ${bars} bars to ${downloads ? 'ferrode.zip, with ferrode.wav inside' : 'ferrode.wav'}`);
  } catch (e) {
    say(getCode(e) === 'declined' ? 'Export cancelled' : `Export failed: ${getMessage(e)}`);
  }
}
