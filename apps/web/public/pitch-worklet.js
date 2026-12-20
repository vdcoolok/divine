// Granular pitch shifter for the Web Audio graph. GStreamer/WebKitGTK applies
// playbackRate through scaletempo (tempo changes, pitch preserved), so this
// restores pitch ratio = playback rate on the graph path.
class DivinePitchShifter extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: "ratio", defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: "k-rate" }];
  }

  constructor() {
    super();
    this.ringSize = 65536;
    this.mask = this.ringSize - 1;
    this.ringL = new Float32Array(this.ringSize);
    this.ringR = new Float32Array(this.ringSize);
    this.writePos = 0;
    this.grainLen = 2048;
    this.hop = 1024;
    this.grains = [];
    this.frameInHop = 0;
    this.ratio = 1;
  }

  spawnGrain(ratio) {
    const delay = Math.ceil(this.grainLen * Math.max(1, ratio)) + 64;
    this.grains.push({ start: (this.writePos - delay) & this.mask, age: 0 });
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0] || [];
    const output = outputs[0] || [];
    const outL = output[0];
    const outR = output[1] || output[0];
    if (!outL) return true;
    const frames = outL.length;
    const inL = input[0];
    const inR = input[1] || input[0];
    const param = parameters.ratio;
    let ratio = param && param.length ? param[0] : this.ratio;
    if (!Number.isFinite(ratio)) ratio = 1;
    ratio = Math.max(0.25, Math.min(4, ratio));
    this.ratio = ratio;
    const bypass = Math.abs(ratio - 1) < 0.0005;
    if (bypass) {
      this.grains.length = 0;
      this.frameInHop = 0;
    }
    for (let i = 0; i < frames; i += 1) {
      const l = inL ? inL[i] : 0;
      const rr = inR ? inR[i] : l;
      const wp = this.writePos;
      this.ringL[wp] = l;
      this.ringR[wp] = rr;
      this.writePos = (wp + 1) & this.mask;
      if (bypass) {
        outL[i] = l;
        if (outR !== outL) outR[i] = rr;
        continue;
      }
      if (this.frameInHop <= 0) {
        this.spawnGrain(ratio);
        this.frameInHop = this.hop;
      }
      this.frameInHop -= 1;
      let sumL = 0;
      let sumR = 0;
      let weight = 0;
      for (let g = this.grains.length - 1; g >= 0; g -= 1) {
        const grain = this.grains[g];
        const p = grain.age;
        if (p >= this.grainLen) {
          this.grains.splice(g, 1);
          continue;
        }
        const srcPos = grain.start + p * ratio;
        const idx = Math.floor(srcPos);
        const frac = srcPos - idx;
        const i0 = idx & this.mask;
        const i1 = (idx + 1) & this.mask;
        const sl = this.ringL[i0] * (1 - frac) + this.ringL[i1] * frac;
        const sr = this.ringR[i0] * (1 - frac) + this.ringR[i1] * frac;
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (p + 0.4)) / this.grainLen);
        sumL += sl * w;
        sumR += sr * w;
        weight += w;
        grain.age += 1;
      }
      if (weight > 0.0001) {
        outL[i] = sumL / weight;
        if (outR !== outL) outR[i] = sumR / weight;
      } else {
        outL[i] = l;
        if (outR !== outL) outR[i] = rr;
      }
    }
    return true;
  }
}

registerProcessor("divine-pitch-shifter", DivinePitchShifter);
