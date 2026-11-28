// Test-only entry, served by the vite dev server at /e2e/harness.html. It mounts the same App as
// shell/main.ts, but with a scripted cast engine and a silent voice, because CI has no WebGPU.
// Everything else (installer, reading background, panes, bridge, save, dialer, camera) is the real code.
import { mount } from 'svelte';
import '../shell/theme.css';
import App from '../shell/App.svelte';
import { MockCastEngine } from '../cast/mock.js';
import type { EngineFactory } from '../shell/app/engines.js';

// One array per generate() call, in the order the game makes them for seed 0 (Case WAKEFIELD).
const SCRIPT: string[][] = [
  ["i've been waiting. ", 'are you there?'], // Beat 2 opener
  ['there you are. ', 'group 314 is on the fax. ', 'read them back to front.'], // F1
  ['she left a voicemail. ', 'nine... seven... one... ', 'group 971.'], // F2
  ['the site has it. ', 'check the page source.'], // F3
];

const engineFactory: EngineFactory = () => ({
  cast: new MockCastEngine(SCRIPT),
  tts: { ready: async () => {}, speak: async (_v, s) => { for await (const _ of s); }, setContacts() {} },
  stt: { ready: async () => {}, enable: async () => {}, disable() {} },
  dispose() {},
});

// Authored pauses (Beat 1, reveal, ending) run at a tenth of their length. The dialer and installer keep real time.
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms / 10));

mount(App, { target: document.getElementById('app')!, props: { engineFactory, sleep, fadeMs: 0 } });
