// Test-only entry, served by the vite dev server at /e2e/harness.html. It mounts the same App as
// shell/main.ts, but with a scripted cast engine and a silent voice, because CI has no WebGPU.
// Everything else (installer, reading background, panes, bridge, save, dialer, camera) is the real code.
import { mount } from 'svelte';
import '../shell/theme.css';
import App from '../shell/App.svelte';
import { MockCastEngine } from '../cast/mock.js';
import type { EngineFactory } from '../shell/app/engines.js';

// One array per generate() call, in the order the game makes them for seed 0 (Case WAKEFIELD). The player's first line is
// a real turn, so the first call is F1. The model is told a cue, never a group: none of these lines holds a digit or a number word.
const SCRIPT: string[][] = [
  ['there you are. ', 'the fax is in your inbox. ', 'read it to me.'], // F1
  ['she left a voicemail. ', 'it is in your inbox.'], // F2
  ['the site has it. ', 'check the page source.'], // F3
];

// Episode 2 (?case=2 or ?case=night-desk): one turn per fragment, F1 and F2 from wren19, F3 from wren19, F4 from tally. No digits or number words.
const DESK_SCRIPT: string[][] = [
  ['you got in. good. ', 'it is a long night.'], // F1
  ['that is the first. ', 'the machine has more.'], // F2
  ['the rota went up on the site. ', 'look at what it is made of.'], // F3
  ['mail. there is a message from the desk. ', 'the top of it, not the middle.'], // F4
];
const wantsDesk = /^(night-desk|2)$/.test(new URLSearchParams(location.search).get('case') ?? '');

// Test controls on window.__tts and window.__stt (the lock tests drive them).
//  __tts.hold = true  -> every speak() waits for __tts.end() after its text is drained (the audio "plays").
//  __tts.gate = true  -> the first sound of every speak() waits for __tts.start() (the bridge shows no text until then).
//  __tts.fail = true  -> every speak() rejects once its text is drained (a voice that errors).
//  __tts.stall = true -> every speak() drains its text and then never sounds and never returns (a voice that hangs).
//  __tts.pending      -> how many speak() calls are waiting.
//  __stt.paused / pauseCalls / resumeCalls / emit(text): emit() is a heard line; it is dropped while paused, like the real client.
type Hold = (() => void) & { touch(): void };
interface BridgeControl { hold(handle: string): Hold }
interface TtsControl { hold: boolean; gate: boolean; fail: boolean; stall: boolean; pending: number; end(): void; start(): void }
interface SttControl { paused: boolean; pauseCalls: number; resumeCalls: number; emit(text: string): void }
declare global {
  interface Window { __enginesMade: number; __tts: TtsControl; __stt: SttControl; __bridge: BridgeControl }
}
const waiting: Array<() => void> = [];
const starting: Array<() => void> = [];
const ttsControl: TtsControl = {
  hold: false,
  gate: false,
  fail: false,
  stall: false,
  start() {
    ttsControl.gate = false;
    for (const r of starting.splice(0)) r();
  },
  pending: 0,
  end() {
    for (const r of waiting.splice(0)) r();
    ttsControl.pending = 0;
  },
};
const sttControl: SttControl = { paused: false, pauseCalls: 0, resumeCalls: 0, emit: () => {} };
window.__tts = ttsControl;
window.__stt = sttControl;

window.__enginesMade = 0; // how many times the app asked for the model workers (the real factory starts the download)
const engineFactory: EngineFactory = (_denylist, onTranscript) => {
  window.__enginesMade += 1;
  sttControl.emit = (text) => {
    if (!sttControl.paused) onTranscript(text);
  };
  return {
    cast: new MockCastEngine(wantsDesk ? DESK_SCRIPT : SCRIPT),
    tts: {
      ready: async () => {},
      speak: async (_v, s, onStart) => {
        for await (const _ of s);
        if (ttsControl.fail) throw new Error('voice failed');
        if (ttsControl.stall) await new Promise<void>(() => {});
        if (ttsControl.gate) await new Promise<void>((r) => starting.push(r)); // the first sound has not started
        onStart?.();
        if (!ttsControl.hold) return;
        ttsControl.pending++;
        await new Promise<void>((r) => waiting.push(r));
      },
      setContacts() {},
    },
    stt: {
      ready: async () => {},
      enable: async () => {},
      disable() {},
      pause() {
        sttControl.paused = true;
        sttControl.pauseCalls++;
      },
      resume() {
        sttControl.paused = false;
        sttControl.resumeCalls++;
      },
    },
    dispose() {},
  };
};

// Authored pauses (Beat 1, reveal, ending) run at a tenth of their length. The dialer and installer keep real time.
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms / 10));

mount(App, { target: document.getElementById('app')!, props: { engineFactory, sleep, fadeMs: 0, onbridge: (b: BridgeControl) => (window.__bridge = b) } });
