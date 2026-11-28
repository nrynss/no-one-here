// Single-writer, single-reader ring of 16 kHz mono samples in a SharedArrayBuffer. The AudioWorklet
// writes; stt.worker.ts reads. Audio lives only here and in the worker's current clip (R8.8).
// Layout: Int32 [0] = samples written, [1] = samples read (both count up and wrap at 2^32), then the data.
// Needs cross-origin isolation (COOP/COEP in vite.config.ts) for SharedArrayBuffer.
export const MIC_PROCESSOR = 'mic-processor'; // name the worklet registers under
export const STT_RATE = 16000;
export const RING_CAPACITY = 1 << 16; // 4.1 s at 16 kHz; must be a power of two
const HEADER_BYTES = 8;

export function createRingBuffer(capacity = RING_CAPACITY): SharedArrayBuffer {
  if (capacity & (capacity - 1)) throw new Error('ring capacity must be a power of two');
  return new SharedArrayBuffer(HEADER_BYTES + capacity * 4);
}

class Ring {
  protected readonly head: Int32Array;
  protected readonly data: Float32Array;
  protected readonly mask: number;
  constructor(sab: SharedArrayBuffer) {
    this.head = new Int32Array(sab, 0, 2);
    this.data = new Float32Array(sab, HEADER_BYTES);
    this.mask = this.data.length - 1;
  }
}

export class RingWriter extends Ring {
  // Writes what fits and returns how many samples it wrote. When the reader has fallen behind the rest
  // is dropped (the newest audio is lost, never the unread audio before it).
  write(samples: Float32Array): number {
    const w = Atomics.load(this.head, 0);
    const used = (w - Atomics.load(this.head, 1)) | 0;
    const n = Math.min(samples.length, this.data.length - used);
    for (let i = 0; i < n; i++) this.data[(w + i) & this.mask] = samples[i]!;
    Atomics.store(this.head, 0, (w + n) | 0);
    return n;
  }
}

export class RingReader extends Ring {
  available(): number {
    return (Atomics.load(this.head, 0) - Atomics.load(this.head, 1)) | 0;
  }
  // Fills `out` and returns true when that many samples are ready; otherwise reads nothing.
  read(out: Float32Array): boolean {
    if (this.available() < out.length) return false;
    const r = Atomics.load(this.head, 1);
    for (let i = 0; i < out.length; i++) out[i] = this.data[(r + i) & this.mask]!;
    Atomics.store(this.head, 1, (r + out.length) | 0);
    return true;
  }
  // Drops everything unread.
  clear(): void {
    Atomics.store(this.head, 1, Atomics.load(this.head, 0));
  }
}

// Streaming resampler by area averaging: each output sample is the mean of the input span it covers,
// which also low-passes when going down (48 kHz -> 16 kHz). Keeps its state between calls.
export class Resampler {
  private readonly ratio: number;
  private acc = 0;
  private filled = 0;
  constructor(inRate: number, outRate: number) {
    this.ratio = inRate / outRate;
  }
  process(input: ArrayLike<number>): Float32Array {
    const out: number[] = [];
    for (let i = 0; i < input.length; i++) {
      const x = input[i]!;
      let left = 1;
      while (left > 1e-9) {
        const take = Math.min(this.ratio - this.filled, left);
        this.acc += x * take;
        this.filled += take;
        left -= take;
        if (this.filled >= this.ratio - 1e-9) {
          out.push(this.acc / this.ratio);
          this.acc = 0;
          this.filled = 0;
        }
      }
    }
    return Float32Array.from(out);
  }
}
