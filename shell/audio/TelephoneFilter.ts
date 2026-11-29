// The telephone line every contact voice goes through (task 8.4). The only owner of this file is
// Group 8; later groups use it, they do not rewrite it.
//
// Graph:  chunk source -> input -> bandpass (300-3400 Hz) -> compressor -> destination
//         looped white noise -> hiss gain (0.01) -> bandpass            (line noise, also band-limited)

// The slice of the Web Audio API this file uses, so tests can pass a fake.
export interface AudioNodeLike {
  connect(dest: AudioNodeLike): unknown;
  disconnect?(): void;
}
export interface AudioParamLike {
  value: number;
}
export interface AudioBufferLike {
  readonly duration: number;
  copyToChannel(src: Float32Array, channel: number): void;
  getChannelData(channel: number): Float32Array;
}
export interface BufferSourceLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  start(when?: number): void;
  stop(when?: number): void;
}
export interface AudioContextLike {
  readonly currentTime: number;
  readonly state: string;
  readonly destination: AudioNodeLike;
  resume(): Promise<void>;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): BufferSourceLike;
  createGain(): AudioNodeLike & { gain: AudioParamLike };
  createBiquadFilter(): AudioNodeLike & { type: string; frequency: AudioParamLike; Q: AudioParamLike };
  createDynamicsCompressor(): AudioNodeLike;
}

export const LOW_HZ = 300;
export const HIGH_HZ = 3400;
export const HISS_GAIN = 0.01;
const HISS_TAIL = 0.3; // seconds of line noise after the last chunk
const NOISE_SECONDS = 2;
const NOISE_RATE = 24000;

export class TelephoneFilter {
  private readonly input: AudioNodeLike & { gain: AudioParamLike };
  private readonly bandpass: AudioNodeLike & { type: string; frequency: AudioParamLike; Q: AudioParamLike };
  private readonly compressor: AudioNodeLike;
  private readonly hissGain: AudioNodeLike & { gain: AudioParamLike };
  private hiss: BufferSourceLike | null = null;
  private nextStart = 0;
  private hissEnd = 0; // context time the current hiss source is scheduled to stop

  constructor(private readonly ctx: AudioContextLike) {
    this.input = ctx.createGain();
    this.bandpass = ctx.createBiquadFilter();
    this.bandpass.type = 'bandpass';
    // Centre on the geometric mean of the band; Q = centre / bandwidth.
    const centre = Math.sqrt(LOW_HZ * HIGH_HZ);
    this.bandpass.frequency.value = centre;
    this.bandpass.Q.value = centre / (HIGH_HZ - LOW_HZ);
    this.compressor = ctx.createDynamicsCompressor();
    this.hissGain = ctx.createGain();
    this.hissGain.gain.value = HISS_GAIN;
    this.input.connect(this.bandpass);
    this.hissGain.connect(this.bandpass);
    this.bandpass.connect(this.compressor);
    this.compressor.connect(ctx.destination);
  }

  // Wraps one PCM chunk (mono Float32) in an AudioBuffer at its own sample rate.
  process(pcm: Float32Array, sampleRate: 24000): AudioBufferLike {
    const buf = this.ctx.createBuffer(1, pcm.length, sampleRate);
    buf.copyToChannel(pcm, 0);
    return buf;
  }

  // The context clock in seconds, so callers can tell when queued audio has ended.
  get now(): number {
    return this.ctx.currentTime;
  }

  // Starts the looped line noise. Safe to call twice. play() uses it and schedules the stop.
  open(): void {
    if (this.hiss) return;
    const buf = this.ctx.createBuffer(1, NOISE_SECONDS * NOISE_RATE, NOISE_RATE);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.hissGain);
    src.start();
    this.hiss = src;
  }

  close(): void {
    this.hiss?.stop();
    this.hiss = null;
  }

  // Plays a processed buffer through the line right after the one before it (no gaps, no overlap).
  // Returns the time the buffer ends.
  async play(buf: AudioBufferLike): Promise<number> {
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    // The hiss lives only while a voice plays. A source that already stopped is replaced by a fresh one.
    if (this.hiss && this.ctx.currentTime >= this.hissEnd) this.hiss = null;
    this.open();
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.input);
    const at = Math.max(this.ctx.currentTime, this.nextStart);
    src.start(at);
    this.nextStart = at + buf.duration;
    // A later stop() replaces an earlier one, so the hiss ends 0.3 s after the last chunk.
    this.hissEnd = this.nextStart + HISS_TAIL;
    this.hiss?.stop(this.hissEnd);
    return this.nextStart;
  }
}
