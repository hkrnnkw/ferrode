import { Engine } from './engine.ts';

// AudioWorklet の中だけにある名前(TypeScript の dom には含まれない)
declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, make: typeof FerrodeProcessor): void;

class FerrodeProcessor extends AudioWorkletProcessor {
  private readonly engine: Engine;
  constructor() {
    super();
    this.engine = new Engine(sampleRate);
    this.engine.onBroken = (track, fx) => this.port.postMessage({ track, fx });
    this.port.onmessage = e => this.engine.receive(e.data);
  }
  process(_: Float32Array[][], [out]: Float32Array[][]): boolean {
    this.engine.frame = currentFrame;
    this.engine.process(out[0], out[1] ?? out[0], out[0].length);
    return true;
  }
}
registerProcessor('ferrode', FerrodeProcessor);
