const outputRate = 16000;
const packetSamples = 1280;

class TysonPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.packet = new ArrayBuffer(packetSamples * 2);
    this.samples = new DataView(this.packet);
    this.offset = 0;
    this.phase = 0;
    this.sum = 0;
    this.count = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      this.sum += sample;
      this.count++;
      this.phase += outputRate;
      if (this.phase < sampleRate) continue;

      const value = Math.max(-1, Math.min(1, this.sum / this.count));
      this.samples.setInt16(this.offset, value * (value < 0 ? 32768 : 32767), true);
      this.offset += 2;
      this.phase -= sampleRate;
      this.sum = 0;
      this.count = 0;
      if (this.offset === this.packet.byteLength) {
        this.port.postMessage(this.packet, [this.packet]);
        this.packet = new ArrayBuffer(packetSamples * 2);
        this.samples = new DataView(this.packet);
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor("tyson-pcm", TysonPcm);
