// Every authored line the game voices for one case (Wakefield by default, or 'night-desk'). The audio pack renders exactly these.
// A line missing here is still spoken, just by live Kokoro. Keep in step with bridge.ts (AUTHORED_FIRST, interrupt,
// climb, afterFragment, acknowledge, partialReply, the Beat 1 identity reply, sayCloseLine, the Night Desk final act) and
// App.svelte (the reveal and Long Night).
import wfInterrupts from '../../core/case/seeds/wakefield/interrupts.json' with { type: 'json' };
import wfNudges from '../../core/case/seeds/wakefield/nudges.json' with { type: 'json' };
import ndInterrupts from '../../core/case/seeds/night-desk/interrupts.json' with { type: 'json' };
import ndNudges from '../../core/case/seeds/night-desk/nudges.json' with { type: 'json' };
import ndFinalAct from '../../core/case/seeds/night-desk/final-act.json' with { type: 'json' };
import ndVoices from '../../core/case/seeds/night-desk/voices.json' with { type: 'json' };
import { voiceForRole } from '../../core/case/seeds/wakefield/cards.js';
import { generate } from '../../core/case/generator.js';
import { readback, REVEAL_LINES } from './script.js';
import { AUTHORED_FIRST, BEAT1_WAITING, BEAT1_WHO, FALLBACK_LINE } from './bridge.js';

export interface FixedLine {
  role: string;
  voiceId: string;
  text: string;
}

const ndVoiceForRole = (role: string): string => Object.values(ndVoices as Record<string, { role: string; voiceId: string }>).find((v) => v.role === role)?.voiceId ?? '';

/**
 * `longNight` is the text of the case's endings/long-night.txt as endings.ts flattens it (it needs Vite to load).
 * `caseId` defaults to Wakefield, so the old one-argument call is unchanged.
 */
export function fixedLines(longNight: string, caseId = 'wakefield'): FixedLine[] {
  const desk = caseId === 'night-desk';
  const interrupts = (desk ? ndInterrupts : wfInterrupts) as typeof wfInterrupts;
  const nudges = (desk ? ndNudges : wfNudges) as unknown as typeof wfNudges;
  const voiceOf = desk ? ndVoiceForRole : voiceForRole;
  const out: FixedLine[] = [];
  const add = (role: string, text: string | undefined): void => {
    if (text) out.push({ role, voiceId: voiceOf(role), text });
  };
  if (desk) {
    add('ally', ndNudges.opening.first.ally);
    for (const [role, t] of Object.entries(ndNudges.opening.who)) add(role, t);
    for (const [, l] of Object.entries(ndFinalAct)) add(l.role, l.text);
  } else {
    add('ally', BEAT1_WHO);
    add('ally', BEAT1_WAITING);
    for (const [role, t] of Object.entries(AUTHORED_FIRST)) add(role, t);
  }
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
  if (desk) {
    add('voice', ndNudges.readback);
    ndNudges.reveal.forEach((t) => add('voice', t));
  } else {
    add('voice', readback(generate(0).relayCode));
    REVEAL_LINES.forEach((t) => add('voice', t));
  }
  add('voice', longNight);
  for (const role of ['ally', 'watcher', 'gone', 'voice']) add(role, FALLBACK_LINE); // any contact's reply can fall back
  const seen = new Set<string>();
  return out.filter((l) => !seen.has(`${l.voiceId}\n${l.text}`) && !!seen.add(`${l.voiceId}\n${l.text}`));
}
