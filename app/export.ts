// 手元への保存。WAV は、演奏を止めずに、画面を固めない大きさに分けて計算する。

import type { OnBroken } from '../src/dsp/protocol.ts';
import type { Program } from '../src/lang/program.ts';
import { renderSteps, encodeWav } from '../src/runtime/render.ts';
import { type Bytes, zip } from '../src/runtime/zip.ts';
import { type Downloads, codeOf, messageOf } from './claude.ts';

const RATE = 44100;
const SLICE = 30; // これだけ計算したら画面に譲る(ミリ秒)

/** progress(0〜1) は、画面に譲るたびに呼ばれる */
async function renderWav(program: Program, bars: number, onBroken: OnBroken, progress: (k: number) => void) {
  const it = renderSteps(program, { bars, sampleRate: RATE, onBroken });
  let s = it.next();
  let t = performance.now();
  while (!s.done) {
    if (performance.now() - t > SLICE) {
      progress(s.value);
      await new Promise(r => setTimeout(r));
      t = performance.now();
    }
    s = it.next();
  }
  return encodeWav(s.value, RATE);
}

function saveHere(name: string, data: Blob): void {
  const href = URL.createObjectURL(data);
  Object.assign(document.createElement('a'), { href, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}
const zipped = (parts: Bytes[]) => new Blob(parts, { type: 'application/zip' });

/** ZIP になる断片を、ファイルとして保存する */
export async function exportZip(
  parts: Bytes[],
  { downloads, say }: { downloads: Downloads | null; say: (text: string) => void },
): Promise<void> {
  const name = 'ferrode-files.zip';
  try {
    if (downloads) await downloads.save({ filename: name, data: zipped(parts) });
    else saveHere(name, zipped(parts));
    say(`Saved every file to ${name}`);
  } catch (e) {
    say(codeOf(e) === 'declined' ? 'Export cancelled' : `Export failed: ${messageOf(e)}`);
  }
}

/** downloads は、claude.ai のページでの保存先。手元で動かしていれば null */
export async function exportWav(
  program: Program,
  { downloads, say, onBroken }: { downloads: Downloads | null; say: (text: string) => void; onBroken: OnBroken },
): Promise<void> {
  const bars = program.songBars || 8;
  try {
    const wav = await renderWav(program, bars, onBroken, k => say(`Exporting ${bars} bars ${Math.round(k * 100)}%`));
    // claude.ai のページは .wav を渡せないので、ZIP に包む
    if (downloads) await downloads.save({ filename: 'ferrode.zip', data: zipped(zip([['ferrode.wav', wav]])) });
    else saveHere('ferrode.wav', new Blob([wav], { type: 'audio/wav' }));
    say(`Exported ${bars} bars to ${downloads ? 'ferrode.zip, with ferrode.wav inside' : 'ferrode.wav'}`);
  } catch (e) {
    say(codeOf(e) === 'declined' ? 'Export cancelled' : `Export failed: ${messageOf(e)}`);
  }
}
