import type { Contact, ContactId } from '../core/case/types.js';
import { buildVoiceRegistry, speakable } from './voices.js';

// main -> worker. The token stream cannot be transferred (Safari and Firefox lack transferable
// streams), so the client sends the text in pieces: speak, then text*, then end.
export type TtsRequest =
  | { type: 'contacts'; contacts: Pick<Contact, 'id' | 'voiceId'>[] }
  | { type: 'speak'; id: string; voiceId: string }
  | { type: 'text'; id: string; text: string }
  | { type: 'end'; id: string }
  | { type: 'cancel'; id: string };

// worker -> main
export type TtsResponse =
  | { type: 'ready' }
  | { type: 'audioChunk'; id: string; pcm: Float32Array; sampleRate: 24000 }
  | { type: 'done'; id: string }
  | { type: 'error'; id: string; message: string };

// The slice of kokoro-js's TextSplitterStream the handler needs.
export interface Splitter {
  push(...text: string[]): void;
  close(): void;
}

export interface TtsDeps {
  createSplitter(): Splitter;
  // One PCM chunk per sentence the splitter completes.
  stream(splitter: Splitter, voice: string): AsyncIterable<Float32Array>;
}

// The splitter does not end a sentence before a lowercase word, and contacts type in lowercase,
// so the first letter after . ! ? is raised. Kokoro reads both cases the same.
export function prepare(text: string): string {
  return speakable(text).replace(/([.!?…]\s+)([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase());
}

/** One throw-away synthesis, so the first real line is not cold. The audio is dropped: nothing is posted or played. */
export async function warmUp(deps: TtsDeps, voice: string): Promise<void> {
  const splitter = deps.createSplitter();
  splitter.push('ok.');
  splitter.close();
  for await (const _pcm of deps.stream(splitter, voice)) void _pcm;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Pure request handler; tts.worker.ts only wires postMessage to it. Lines are voiced one at a time
// (one Kokoro session). Text for a queued line is buffered in its splitter until its turn.
export function createTtsHandler(deps: TtsDeps, post: (res: TtsResponse) => void): (req: TtsRequest) => Promise<void> {
  let registry = new Map<ContactId, string>();
  let tail: Promise<void> = Promise.resolve();
  // `held` is the text tail not yet pushed (trailing digits, or a sentence end), so a number or a
  // sentence break split across tokens is rewritten whole.
  const lines = new Map<string, { splitter: Splitter; closed: boolean; cancelled: boolean; held: string }>();

  const run = async (id: string, voice: string): Promise<void> => {
    const line = lines.get(id)!;
    try {
      for await (const pcm of deps.stream(line.splitter, voice)) {
        if (line.cancelled) break;
        post({ type: 'audioChunk', id, pcm, sampleRate: 24000 });
      }
      if (!line.cancelled) post({ type: 'done', id });
    } catch (e) {
      post({ type: 'error', id, message: message(e) });
    } finally {
      lines.delete(id);
    }
  };

  return async (req) => {
    switch (req.type) {
      case 'contacts':
        try {
          registry = buildVoiceRegistry(req.contacts);
        } catch (e) {
          post({ type: 'error', id: '', message: message(e) });
        }
        return;
      case 'speak': {
        if (![...registry.values()].includes(req.voiceId)) {
          post({ type: 'error', id: req.id, message: `voice ${req.voiceId} belongs to no registered contact` });
          return;
        }
        lines.set(req.id, { splitter: deps.createSplitter(), closed: false, cancelled: false, held: '' });
        tail = tail.then(() => run(req.id, req.voiceId));
        return;
      }
      case 'text': {
        const line = lines.get(req.id);
        if (!line || line.closed || line.cancelled) return;
        const text = line.held + req.text;
        const cut = text.search(/(?:\d+|[.!?…]+\s*)$/);
        const at = cut < 0 ? text.length : cut;
        line.held = text.slice(at);
        if (at > 0) line.splitter.push(prepare(text.slice(0, at)));
        return;
      }
      case 'end':
      case 'cancel': {
        const line = lines.get(req.id);
        if (!line) return;
        if (req.type === 'cancel') line.cancelled = true;
        if (!line.closed) {
          line.closed = true;
          if (line.held && !line.cancelled) line.splitter.push(prepare(line.held));
          line.splitter.close();
        }
        return;
      }
    }
  };
}
