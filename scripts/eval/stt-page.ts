// Page for scripts/stt-smoke.ts: real stt.worker, real MicProcessor worklet, real getUserMedia (a fake mic from a file).
import { SttClient, type SttWorkerLike } from '../../cast/stt-client';
import workletUrl from '../../shell/audio/MicProcessor.worklet.ts?worker&url';

const w = window as unknown as { __stt: unknown };
w.__stt = {
  async run(waitMs: number) {
    const t0 = performance.now();
    const worker = new Worker(new URL('../../cast/stt.worker.ts', import.meta.url), { type: 'module' });
    const heard: { text: string; atMs: number }[] = [];
    const client = new SttClient(
      worker as unknown as SttWorkerLike,
      { workletUrl, getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c), createContext: () => new AudioContext() },
      (text) => heard.push({ text, atMs: Math.round(performance.now() - t0) }),
    );
    await client.ready();
    const readyMs = Math.round(performance.now() - t0);
    await client.enable();
    await new Promise((r) => setTimeout(r, waitMs));
    client.dispose();
    return { readyMs, heard };
  },
};
