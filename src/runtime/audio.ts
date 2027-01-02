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
/** エンジンからの知らせ */
export interface Reports {
  /** 音色や fx が発散したので、エンジンが止めた */
  onBroken: OnBroken;
  /** エンジンが例外で止まった。この出口からは、もう音が出ない */
  onDead: () => void;
}
async function openWorklet(ctx: AudioContext, out: AudioNode, { onBroken, onDead }: Reports): Promise<Way> {
  await ctx.audioWorklet.addModule(new URL('../dsp/worklet.js', import.meta.url));
  const node = new AudioWorkletNode(ctx, 'ferrode', { numberOfInputs: 0, outputChannelCount: [2] });
  node.connect(out);
  node.port.onmessage = e => onBroken(e.data.track, e.data.fx);
  node.onprocessorerror = e => {
    console.error('The audio engine stopped', e);
    onDead();
  };
  return { send: m => node.port.postMessage(m), mode: 'worklet' };
}
function openScript(ctx: AudioContext, out: AudioNode, { onBroken, onDead }: Reports): Way {
  const engine = new Engine(ctx.sampleRate);
  const node = ctx.createScriptProcessor(2048, 0, 2);
  engine.onBroken = onBroken;
  node.onaudioprocess = ev => {
    const L = ev.outputBuffer.getChannelData(0);
    const R = ev.outputBuffer.getChannelData(1);
    engine.frame = Math.round(ev.playbackTime * ctx.sampleRate);
    try {
      for (let i = 0; i < L.length; i += BLOCK)
        engine.process(L.subarray(i, i + BLOCK), R.subarray(i, i + BLOCK), BLOCK);
    } catch (e) {
      console.error('The audio engine stopped', e);
      node.onaudioprocess = null;
      kept.delete(node);
      onDead();
    }
  };
  node.connect(out);
  kept.add(node);
  return { send: m => engine.receive(m), mode: 'script' };
}

export async function openAudio(reports: Reports): Promise<Audio> {
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  const meter = new AnalyserNode(ctx, { fftSize: 8192 });
  const out = new GainNode(ctx);
  meter.connect(out).connect(ctx.destination);
  /** 全体の音を消す・戻す。波形は手前の meter で見ているので、消しても進み続ける */
  const hush = (on: boolean): void => void out.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.008);
  const way = await openWorklet(ctx, meter, reports).catch(e => {
    console.warn('AudioWorklet is unavailable, using a fallback', e);
    return openScript(ctx, meter, reports);
  });
  return { ctx, meter, ...way, hush };
}
