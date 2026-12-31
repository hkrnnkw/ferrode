// ブラウザの音声出力。AudioWorklet が使えない環境では ScriptProcessor で代わりに鳴らす。

import { Engine } from '../dsp/engine.js';
import { BLOCK } from '../dsp/synth.js';

/** onBroken(トラック名) は、音色が発散してエンジンが止めたときに呼ばれる */
export async function openAudio(onBroken) {
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  const meter = new AnalyserNode(ctx, { fftSize: 8192 });
  const out = new GainNode(ctx);
  meter.connect(out).connect(ctx.destination);
  /** 全体の音を消す・戻す。波形は手前の meter で見ているので、消しても進み続ける */
  const hush = on => out.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.008);
  let send;
  let mode = 'worklet';
  try {
    await ctx.audioWorklet.addModule(new URL('../dsp/worklet.js', import.meta.url));
    const node = new AudioWorkletNode(ctx, 'ferrode', { numberOfInputs: 0, outputChannelCount: [2] });
    node.connect(meter);
    node.port.onmessage = e => onBroken?.(e.data.track, e.data.fx);
    send = m => node.port.postMessage(m);
  } catch (e) {
    console.warn('AudioWorklet is unavailable, using a fallback', e);
    mode = 'script';
    const engine = new Engine(ctx.sampleRate);
    const node = ctx.createScriptProcessor(2048, 0, 2);
    engine.onBroken = onBroken;
    node.onaudioprocess = ev => {
      const L = ev.outputBuffer.getChannelData(0);
      const R = ev.outputBuffer.getChannelData(1);
      engine.frame = Math.round(ev.playbackTime * ctx.sampleRate);
      for (let i = 0; i < L.length; i += BLOCK)
        engine.process(L.subarray(i, i + BLOCK), R.subarray(i, i + BLOCK), BLOCK);
    };
    node.connect(meter);
    ctx.ferrodeNode = node; // 参照が切れて止まるのを防ぐ
    send = m => engine.receive(m);
  }
  return { ctx, meter, send, mode, hush };
}
