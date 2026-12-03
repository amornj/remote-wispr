// Integrate samples over each output interval. The accumulator survives block
// boundaries, including non-integer ratios such as 44.1 kHz -> 16 kHz.
export class PcmResampler {
  constructor(inputRate, outputRate = 16000) {
    if (inputRate < outputRate || !Number.isFinite(inputRate)) throw new Error('Unsupported sample rate');
    this.ratio = inputRate / outputRate;
    this.weight = 0;
    this.sum = 0;
  }
  process(input) {
    const output = [];
    for (const sample of input) {
      let remaining = 1;
      while (remaining > 1e-9) {
        const used = Math.min(remaining, this.ratio - this.weight);
        this.sum += sample * used;
        this.weight += used;
        remaining -= used;
        if (this.weight >= this.ratio - 1e-9) {
          const value = Math.max(-1, Math.min(1, this.sum / this.ratio));
          output.push(Math.round(value * (value < 0 ? 32768 : 32767)));
          this.sum = 0;
          this.weight = 0;
        }
      }
    }
    return Int16Array.from(output);
  }
}
