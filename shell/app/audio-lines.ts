// Every authored line the game voices for case 0 (Wakefield). The audio pack renders exactly these.
// A line missing here is still spoken, just by live Kokoro. Keep in step with bridge.ts (AUTHORED_FIRST, interrupt,
// climb, afterFragment, acknowledge, partialReply, the Beat 1 identity reply, sayCloseLine) and App.svelte (the reveal and Long Night).
import interrupts from '../../core/case/seeds/wakefield/interrupts.json' with { type: 'json' };
import nudges from '../../core/case/seeds/wakefield/nudges.json' with { type: 'json' };
import { voiceForRole } from '../../core/case/seeds/wakefield/cards.js';
import { generate } from '../../core/case/generator.js';
import { readback, REVEAL_LINES } from './script.js';
import { AUTHORED_FIRST, BEAT1_WAITING, BEAT1_WHO, FALLBACK_LINE } from './bridge.js';

export interface FixedLine {
  role: string;
  voiceId: string;
  text: string;
}

/** `longNight` is the text of endings/long-night.txt as endings.ts flattens it (it needs Vite to load). */
export function fixedLines(longNight: string): FixedLine[] {
  const out: FixedLine[] = [];
  const add = (role: string, text: string | undefined): void => {
    if (text) out.push({ role, voiceId: voiceForRole(role), text });
  };
  add('ally', BEAT1_WHO);
  add('ally', BEAT1_WAITING);
  for (const [role, t] of Object.entries(AUTHORED_FIRST)) add(role, t);
  for (const [role, e] of Object.entries(interrupts)) e.lines.forEach((t) => add(role, t));
  for (const [role, gates] of Object.entries(nudges.ladder)) {
    for (const rungs of Object.values(gates)) for (const r of rungs) if ('text' in r) add(role, r.text);
  }
  for (const [role, m] of Object.entries(nudges.medium)) Object.values(m).forEach((t) => add(role, t));
  for (const [role, t] of Object.entries(nudges.dialer)) add(role, t);
  for (const group of [nudges.ack, nudges.partial, nudges.floor, nudges.ask]) {
    for (const [role, t] of Object.entries(group)) add(role, t);
  }
  for (const [role, m] of Object.entries(nudges.partialIn)) Object.values(m).forEach((t) => add(role, t));
  add('ally', nudges.beat1.identity);
  add('voice', nudges.close.voice);
  add('voice', readback(generate(0).relayCode));
  REVEAL_LINES.forEach((t) => add('voice', t));
  add('voice', longNight);
  for (const role of ['ally', 'watcher', 'gone', 'voice']) add(role, FALLBACK_LINE); // any contact's reply can fall back
  const seen = new Set<string>();
  return out.filter((l) => !seen.has(`${l.voiceId}\n${l.text}`) && !!seen.add(`${l.voiceId}\n${l.text}`));
}
