// WAV の書き出し。演奏を止めずに、画面を固めない大きさに分けて計算する。

import { renderSteps, encodeWav } from '../src/runtime/render.ts';
import { zipOne } from '../src/runtime/zip.ts';

const RATE = 44100;
const SLICE = 30; // これだけ計算したら画面に譲る(ミリ秒)

/** progress(0〜1) は、画面に譲るたびに呼ばれる */
async function renderWav(program, bars, onBroken, progress) {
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

function saveHere(wav) {
  const href = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
  Object.assign(document.createElement('a'), { href, download: 'ferrode.wav' }).click();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}
/** claude.ai のページは .wav を渡せないので、ZIP に包む */
const saveZip = (downloads, wav) =>
  downloads.save({
    filename: 'ferrode.zip',
    data: new Blob(zipOne('ferrode.wav', wav), { type: 'application/zip' }),
  });

/** downloads は、claude.ai のページでの保存先。手元で動かしていれば null */
export async function exportWav(program, { downloads, say, onBroken }) {
  const bars = program.songBars || 8;
  try {
    const wav = await renderWav(program, bars, onBroken, k => say(`Exporting ${bars} bars ${Math.round(k * 100)}%`));
    if (downloads) await saveZip(downloads, wav);
    else saveHere(wav);
    say(`Exported ${bars} bars to ${downloads ? 'ferrode.zip, with ferrode.wav inside' : 'ferrode.wav'}`);
  } catch (e) {
    say(e?.code === 'declined' ? 'Export cancelled' : `Export failed: ${e?.message ?? e}`);
  }
}
