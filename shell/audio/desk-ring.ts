// The soft ring of the Night Desk (spec section 7, "The soft ring"). Two sine tones, 440 Hz and 480 Hz,
// 0.8 s on and 1.6 s off, at most three rings, never louder than 0.04 (the handshake uses 0.06 to 0.1).
// No noise burst, no sweep, no stinger. It only sounds after the DIAL press: the caller (bridge.ts) never calls
// play() before that, and the text INCOMING is on screen first, so a blocked audio context loses only the sound.
// Only the Web Audio methods the test fake has are used: createOscillator, createGain, setValueAtTime, start, stop, connect, disconnect.

export const RING_HZ = [440, 480] as const;
export const RING_ON_S = 0.8;
export const RING_OFF_S = 1.6;
export const RING_GAIN = 0.04;
export const MAX_RINGS = 3;

/** Seconds from the first ring to the end of the last one's tone. */
export const ringSpanS = (rings: number): number => Math.max(0, rings - 1) * (RING_ON_S + RING_OFF_S) + RING_ON_S;

type Ctx = Pick<AudioContext, 'createOscillator' | 'createGain' | 'destination' | 'currentTime' | 'resume' | 'state'>;

export class DeskRing {
  private nodes: { osc: OscillatorNode[]; gain: GainNode } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly onHide = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') this.stop();
  };

  /** `ctx` is the shared audio context (unlockAudio()), or undefined when audio is not available. */
  constructor(private readonly ctx: () => Ctx | undefined) {}

  /** Number of rings the last play() scheduled (after the cap). */
  scheduled = 0;

  /** Rings `rings` times (capped at three). Safe to call without audio: it then does nothing. */
  play(rings: number): void {
    this.stop();
    const n = Math.min(MAX_RINGS, Math.max(0, Math.floor(rings)));
    this.scheduled = n;
    const ctx = this.ctx();
    if (!ctx || n === 0) return;
    try {
      if (ctx.state === 'suspended') void ctx.resume();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, ctx.currentTime);
      const t0 = ctx.currentTime + 0.05;
      for (let i = 0; i < n; i++) {
        const at = t0 + i * (RING_ON_S + RING_OFF_S);
        gain.gain.setValueAtTime(RING_GAIN, at);
        gain.gain.setValueAtTime(0, at + RING_ON_S);
      }
      gain.connect(ctx.destination);
      const osc = RING_HZ.map((hz) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(hz, ctx.currentTime);
        o.connect(gain);
        o.start(t0);
        o.stop(t0 + ringSpanS(n) + 0.05);
        return o;
      });
      this.nodes = { osc, gain };
      this.timer = setTimeout(() => this.stop(), (ringSpanS(n) + 0.2) * 1000);
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onHide);
    } catch {
      // shortcut: a failed context leaves the ring silent; the INCOMING text and the ANSWER button carry the beat
      this.stop();
    }
  }

  /** On answer, on page hide and on close. Safe to call twice. */
  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onHide);
    const n = this.nodes;
    this.nodes = null;
    if (!n) return;
    for (const o of n.osc) {
      try {
        o.stop();
      } catch {
        // already stopped
      }
      o.disconnect();
    }
    n.gain.disconnect();
  }
}
