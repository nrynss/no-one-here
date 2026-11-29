// Dial-up handshake, then a quiet hiss loop. All synthesised; no audio files.
type Ctx = AudioContext;

interface Tone {
  at: number; // seconds from start
  len: number;
  f0: number;
  f1: number; // end frequency (a chirp when different from f0)
  type?: OscillatorType;
  gain?: number;
}

// About 6 s: dial tone, DTMF-ish pulses, carrier detect, negotiation chirps.
export const HANDSHAKE: readonly Tone[] = [
  { at: 0.0, len: 0.5, f0: 350, f1: 350, gain: 0.08 },
  { at: 0.0, len: 0.5, f0: 440, f1: 440, gain: 0.08 },
  ...[697, 770, 852, 941, 770, 852, 697].map((f, i) => ({ at: 0.6 + i * 0.12, len: 0.08, f0: f, f1: 1209 + (i % 3) * 130, gain: 0.07 })),
  { at: 1.6, len: 0.9, f0: 2100, f1: 2100, gain: 0.1 }, // answer tone
  { at: 2.6, len: 0.5, f0: 1300, f1: 1300, gain: 0.08 }, // carrier detect
  { at: 3.2, len: 0.4, f0: 980, f1: 1850, gain: 0.08 }, // chirps
  { at: 3.7, len: 0.4, f0: 1850, f1: 980, gain: 0.08 },
  { at: 4.2, len: 0.3, f0: 1200, f1: 2400, type: 'square', gain: 0.04 },
  { at: 4.6, len: 0.3, f0: 2400, f1: 1200, type: 'square', gain: 0.04 },
  { at: 5.0, len: 0.9, f0: 1500, f1: 1700, type: 'sawtooth', gain: 0.03 },
];
export const HANDSHAKE_SECONDS = 6;
// The hiss bed fades to silence this long after it starts, then stays silent until stop().
export const HISS_FADE_AFTER = 4; // seconds after the hiss starts (about 10 s after play())
export const HISS_FADE_SECONDS = 2;

export class ModemSoundscape {
  private ctx?: Ctx;
  private master?: GainNode;
  private hiss?: AudioBufferSourceNode;
  private lfo?: OscillatorNode;
  private timer?: ReturnType<typeof setTimeout>;
  private nodes: OscillatorNode[] = [];

  constructor(private readonly make: () => Ctx = () => new AudioContext()) {}

  play(): void {
    if (this.master) return;
    const ctx = (this.ctx ??= this.make());
    void ctx.resume?.();
    const master = (this.master = ctx.createGain());
    master.gain.value = 1;
    master.connect(ctx.destination);
    const t0 = ctx.currentTime;
    for (const t of HANDSHAKE) this.tone(ctx, master, t0, t);
    this.timer = setTimeout(() => this.startHiss(), HANDSHAKE_SECONDS * 1000);
  }

  stop(): void {
    clearTimeout(this.timer);
    for (const n of [...this.nodes, this.lfo]) {
      try {
        n?.stop();
      } catch {
        /* already stopped */
      }
    }
    try {
      this.hiss?.stop();
    } catch {
      /* already stopped */
    }
    this.master?.disconnect();
    this.nodes = [];
    this.master = this.hiss = this.lfo = undefined;
  }

  private tone(ctx: Ctx, out: AudioNode, t0: number, t: Tone): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = t.type ?? 'sine';
    const a = t0 + t.at;
    osc.frequency.setValueAtTime(t.f0, a);
    if (t.f1 !== t.f0) osc.frequency.linearRampToValueAtTime(t.f1, a + t.len);
    g.gain.setValueAtTime(t.gain ?? 0.06, a);
    g.gain.setValueAtTime(0, a + t.len);
    osc.connect(g).connect(out);
    osc.start(a);
    osc.stop(a + t.len + 0.01);
    this.nodes.push(osc);
  }

  private startHiss(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = (this.hiss = ctx.createBufferSource());
    src.buffer = buf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 3000;
    const vol = ctx.createGain();
    vol.gain.value = 0.02;
    const lfo = (this.lfo = ctx.createOscillator());
    lfo.frequency.value = 0.2;
    const depth = ctx.createGain();
    depth.gain.value = 0.008;
    lfo.connect(depth).connect(vol.gain);
    src.connect(filter).connect(vol).connect(this.master);
    src.start();
    lfo.start();
    // Fade out. The LFO is stopped with the fade so it cannot lift the gain again.
    const now = ctx.currentTime;
    const off = now + HISS_FADE_AFTER + HISS_FADE_SECONDS;
    vol.gain.setValueAtTime(0.02, now + HISS_FADE_AFTER);
    vol.gain.linearRampToValueAtTime(0, off);
    depth.gain.setValueAtTime(0.008, now + HISS_FADE_AFTER);
    depth.gain.linearRampToValueAtTime(0, off);
    src.stop(off);
    lfo.stop(off);
  }
}

let shared: Ctx | undefined;

/** Create or resume the one shared AudioContext. Call it from a user gesture. */
export function unlockAudio(make: () => Ctx = () => new AudioContext()): Ctx | undefined {
  try {
    if (!shared || shared.state === 'closed') shared = make();
    void shared.resume?.();
    return shared;
  } catch {
    return undefined; // no audio available
  }
}

/** Close the shared context (page hide, tests). A later unlockAudio makes a new one. */
export function closeAudio(): void {
  const ctx = shared;
  shared = undefined;
  void ctx?.close?.();
}

/**
 * Short low tone for a failed check (installer step 4).
 * shortcut: before the first user gesture the shared context may be suspended, so the
 * tone can be silent; once the player presses a key or clicks, later tones sound.
 */
export function errorTone(make?: () => Ctx): void {
  const ctx = unlockAudio(make);
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.value = 120;
    g.gain.value = 0.1;
    osc.connect(g).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
    osc.onended = () => g.disconnect();
  } catch {
    /* no audio available */
  }
}
