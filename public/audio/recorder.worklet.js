import { PcmResampler } from './resampler.mjs';
class Recorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.resampler = new PcmResampler(sampleRate);
    this.buffer = new Int16Array(3200);
    this.position = 0;
    this.stopped = false;
    this.port.onmessage = ({ data }) => {
      if (data === 'stop') {
        this.flush();
        this.stopped = true;
        this.port.postMessage({ type: 'flushed' });
      }
    };
  }
  flush() {
    if (!this.position) return;
    const bytes = new ArrayBuffer(this.position * 2);
    const view = new DataView(bytes);
    for (let i = 0; i < this.position; i++) view.setInt16(i * 2, this.buffer[i], true);
    this.port.postMessage({ type: 'audio', bytes }, [bytes]);
    this.position = 0;
  }
  process(inputs) {
    if (this.stopped) return false;
    const channels = inputs[0];
    if (!channels?.length) return true;
    const mono = new Float32Array(channels[0].length);
    for (const channel of channels) for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / channels.length;
    let energy = 0;
    for (const value of mono) energy += value * value;
    for (const value of this.resampler.process(mono)) {
      this.buffer[this.position++] = value;
      if (this.position === this.buffer.length) this.flush();
    }
    this.port.postMessage({ type: 'level', level: Math.sqrt(energy / mono.length) });
    return true;
  }
}
registerProcessor('wispr-recorder', Recorder);
