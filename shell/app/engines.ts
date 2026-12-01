// The real workers and audio, built in the browser only. Tests give the App their own.
import { CastClient, type WorkerLike } from '../../cast/cast-client.js';
import { SttClient, type SttWorkerLike } from '../../cast/stt-client.js';
import { AudioPack } from '../../cast/audio-pack.js';
import { TtsClient, type TtsWorkerLike } from '../../cast/tts-client.js';
import type { CastEngine } from '../../cast/harness.js';
import type { Contact } from '../../core/case/types.js';
import { TelephoneFilter, type AudioContextLike } from '../audio/TelephoneFilter.js';
import { FALLBACK_LINE } from './bridge.js';
import { unlockAudio } from '../audio/ModemSoundscape.js';
import workletUrl from '../audio/MicProcessor.worklet.ts?worker&url';

export interface Engines {
  cast: CastEngine;
  tts: { ready(): Promise<void>; speak(voiceId: string, t: AsyncIterable<string>, onStart?: () => void, alive?: () => void): Promise<void>; speakLine?(voiceId: string, text: string, onStart?: () => void, alive?: () => void): Promise<void>; setContacts(c: Pick<Contact, 'id' | 'voiceId'>[]): void };
  stt: { ready(): Promise<void>; enable(): Promise<void>; disable(): void; pause?(): void; resume?(): void };
  dispose(): void;
}

export type EngineFactory = (denylist: string[], onTranscript: (text: string) => void) => Engines | null;

/** null where there are no workers (jsdom, very old browsers): the game then plays in archive mode. */
export const createEngines: EngineFactory = (denylist, onTranscript) => {
  if (typeof Worker === 'undefined') return null;
  const cast = new CastClient(new Worker(new URL('../../cast/cast.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike, denylist);
  const ttsWorker = new Worker(new URL('../../cast/tts.worker.ts', import.meta.url), { type: 'module' }) as unknown as TtsWorkerLike;
  const sttWorker = new Worker(new URL('../../cast/stt.worker.ts', import.meta.url), { type: 'module' }) as unknown as SttWorkerLike;
  // The telephone line is built on first use, after the first gesture has unlocked audio.
  let line: TelephoneFilter | undefined;
  const get = (): TelephoneFilter => (line ??= new TelephoneFilter((unlockAudio() ?? new AudioContext()) as unknown as AudioContextLike));
  const tts = new TtsClient(ttsWorker, { process: (pcm, r) => get().process(pcm, r), play: (b) => get().play(b),
    // Read only after a chunk has played, so the line (and the AudioContext) exists by then.
    get now() { return line?.now ?? 0; },
  }, new AudioPack((u, i) => fetch(u, i)));
  tts.setKnownLines([FALLBACK_LINE]); // the fallback arrives as a stream; the pack voices it with no synthesis
  const stt = new SttClient(
    sttWorker,
    { workletUrl, getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c), createContext: () => new AudioContext() },
    onTranscript,
  );
  return { cast, tts, stt, dispose: () => { cast.dispose(); tts.dispose(); stt.dispose(); line?.close(); } };
};
