import { Engine } from './engine.js';

class FerrodeProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.engine = new Engine(sampleRate);
    this.engine.onBroken = (track, fx) => this.port.postMessage({ track, fx });
    this.port.onmessage = e => this.engine.receive(e.data);
  }
  process(_, [out]) {
    this.engine.frame = currentFrame;
    this.engine.process(out[0], out[1] ?? out[0], out[0].length);
    return true;
  }
}
registerProcessor('ferrode', FerrodeProcessor);
