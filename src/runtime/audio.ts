// ブラウザの音声出力。AudioWorklet が使えない環境では ScriptProcessor で代わりに鳴らす。

import { Engine } from '../dsp/engine.ts';
import type { Message, OnBroken } from '../dsp/protocol.ts';
import { BLOCK } from '../dsp/synth.ts';

export interface Audio {
  ctx: AudioContext;
  /** 波形を見る所。hush より手前にある */
  meter: AnalyserNode;
  send: (m: Message) => void;
  mode: 'worklet' | 'script';
  /** 全体の音を消す・戻す */
  hush: (on: boolean) => void;
}

/** 参照が切れて、鳴っている途中で止まるのを防ぐ */
export const kept = new Set<ScriptProcessorNode>();

type Way = Pick<Audio, 'send' | 'mode'>;
async function viaWorklet(ctx: AudioContext, out: AudioNode, onBroken: OnBroken): Promise<Way> {
  await ctx.audioWorklet.addModule(new URL('../dsp/worklet.js', import.meta.url));
  const node = new AudioWorkletNode(ctx, 'ferrode', { numberOfInputs: 0, outputChannelCount: [2] });
  node.connect(out);
  node.port.onmessage = e => onBroken(e.data.track, e.data.fx);
  return { send: m => node.port.postMessage(m), mode: 'worklet' };
}
function viaScript(ctx: AudioContext, out: AudioNode, onBroken: OnBroken): Way {
  const engine = new Engine(ctx.sampleRate);
  const node = ctx.createScriptProcessor(2048, 0, 2);
  engine.onBroken = onBroken;
  node.onaudioprocess = ev => {
    const L = ev.outputBuffer.getChannelData(0);
    const R = ev.outputBuffer.getChannelData(1);
    engine.frame = Math.round(ev.playbackTime * ctx.sampleRate);
    for (let i = 0; i < L.length; i += BLOCK) engine.process(L.subarray(i, i + BLOCK), R.subarray(i, i + BLOCK), BLOCK);
  };
  node.connect(out);
  kept.add(node);
  return { send: m => engine.receive(m), mode: 'script' };
}

/** onBroken(トラック名) は、音色が発散してエンジンが止めたときに呼ばれる */
export async function openAudio(onBroken: OnBroken): Promise<Audio> {
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  const meter = new AnalyserNode(ctx, { fftSize: 8192 });
  const out = new GainNode(ctx);
  meter.connect(out).connect(ctx.destination);
  /** 全体の音を消す・戻す。波形は手前の meter で見ているので、消しても進み続ける */
  const hush = (on: boolean): void => void out.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.008);
  const way = await viaWorklet(ctx, meter, onBroken).catch(e => {
    console.warn('AudioWorklet is unavailable, using a fallback', e);
    return viaScript(ctx, meter, onBroken);
  });
  return { ctx, meter, ...way, hush };
}
