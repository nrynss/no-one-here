// Page for scripts/tts-smoke.ts: real tts.worker, real TelephoneFilter, real Web Audio.
import { TtsClient, type TtsWorkerLike } from '../../cast/tts-client';
import { TelephoneFilter, type AudioContextLike } from '../../shell/audio/TelephoneFilter';

const w = window as unknown as { __tts: unknown };
w.__tts = {
  async run(contacts: { id: string; voiceId: string }[], lines: { voiceId: string; text: string }[], tokenDelayMs: number, line: boolean) {
    const t0 = performance.now();
    const worker = new Worker(new URL('../../cast/tts.worker.ts', import.meta.url), { type: 'module' });
    const real = new AudioContext();
    const analyser = real.createAnalyser();
    analyser.connect(real.destination);
    // Tap the end of the line so the page can measure what is actually played.
    const ctx = new Proxy(real, {
      get: (t, p) => (p === 'destination' ? analyser : typeof (t as never)[p] === 'function' ? (t as unknown as Record<PropertyKey, (...a: unknown[]) => unknown>)[p]!.bind(t) : (t as never)[p]),
    }) as unknown as AudioContextLike;
    const filter = new TelephoneFilter(ctx);
    // --no-line: same chunks, straight to the speakers, to hear what the filter adds.
    const play = line ? filter : { process: (pcm: Float32Array, r: 24000) => filter.process(pcm, r), play: async (b: unknown) => { const s = real.createBufferSource(); s.buffer = b as AudioBuffer; s.connect(analyser); s.start(); return 0; } };
    const chunkAt: number[] = [];
    const client = new TtsClient(worker as unknown as TtsWorkerLike, {
      process: (pcm, r) => { chunkAt.push(performance.now() - t0); return play.process(pcm, r); },
      play: (b) => play.play(b),
    });
    await client.ready();
    const readyMs = performance.now() - t0;
    client.setContacts(contacts);
    const buf = new Float32Array(analyser.fftSize);
    let peak = 0;
    const timer = setInterval(() => { analyser.getFloatTimeDomainData(buf); for (const x of buf) peak = Math.max(peak, Math.abs(x)); }, 20);
    const out = [];
    for (const l of lines) {
      const start = performance.now();
      const before = chunkAt.length;
      async function* tokens() { for (const t of l.text.match(/\S+\s*/g) ?? []) { await new Promise((r) => setTimeout(r, tokenDelayMs)); yield t; } }
      await client.speak(l.voiceId, tokens());
      const end = performance.now();
      out.push({ voiceId: l.voiceId, firstChunkMs: Math.round(chunkAt[before]! - (start - t0)), tokensMs: Math.round(l.text.split(/\s+/).length * tokenDelayMs), totalMs: Math.round(end - start), chunks: chunkAt.length - before });
    }
    await new Promise((r) => setTimeout(r, 6000)); // let the queued audio play out
    clearInterval(timer);
    client.dispose();
    return { readyMs: Math.round(readyMs), lines: out, peak };
  },
};
