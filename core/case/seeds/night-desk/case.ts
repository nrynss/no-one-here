// Case NIGHT DESK (episode 2), hand-built like wakefield() in generator.ts. Spec: section 2, 4, 5.
// Fragment values hold exactly one standalone 3-digit group and one HH:MM time and NO decoy number:
// decoys (217, 311, 305, the voicemail slip) live only in the artefact files.
import type { CaseGraph, Contact, Fragment } from '../../types.js';
import voices from './voices.json' with { type: 'json' };
import { fillAlly } from '../../../guided/hints.js';
import hints from './hints.json' with { type: 'json' };

export const NIGHT_DESK = 'night-desk';
export const NIGHT_DESK_CARDS_DIR = 'core/case/seeds/night-desk/cards';

type Entry = { role: string; voiceId: string };
const VOICES = voices as Record<string, Entry>;
const HINTS = hints as unknown as Record<string, { cue: string; hints: [string, string] }>;

/** Authored hint text for a night-desk fragment: rung 1 names the place, rung 2 narrows inside it. */
export const nightDeskHint = (graph: CaseGraph, fragmentId: string, rung: 1 | 2): string => fillAlly(HINTS[fragmentId]!.hints[rung - 1]!, graph);

/** What to do when nothing is open to find yet: ask the next thing. Keyed by the fragment the pending gate hands over. No digits. */
const ASK: Record<string, [string, string]> = {
  F1: ['say hi to {ally}. tell them you are here.', 'type hello. {ally} is waiting on you.'],
  F2: ['report the first group to {ally}. then wait. the phone will ring.', 'it rings on its own. stay at the desk.'],
  F3: ['ask {ally} where the rota is kept. the log, the schedule, the desk page.', 'ask {ally} where the log is kept. the rota is on the site.'],
  F4: ['ask about the mail. is there any mail?', 'ask tally if there is any mail. then look in the INBOX.'],
};

/** The hint while no fragment is open: names what to ask for next. Null when there is nothing left to ask. */
export const nightDeskAsk = (graph: CaseGraph, fragmentId: string, rung: 1 | 2): string | null => {
  const t = ASK[fragmentId]?.[rung - 1];
  return t ? fillAlly(t, graph) : null;
};

function contact(role: string, handle: string): Contact {
  return { id: role, handle, voiceId: VOICES[handle]!.voiceId, cardPath: `${NIGHT_DESK_CARDS_DIR}/${handle}.md` };
}

export function nightDesk(): CaseGraph {
  // Medium is the shell's tab: the voicemail rides the 'chat' slot as Wakefield's F2 does, the mail headers are 'email'.
  const fragments: Fragment[] = [
    { id: 'F1', medium: 'fax', value: 'Handover fax, call logged 02:41. EXT 403. Note: "go by the clock, earliest first - T."', verified: true },
    { id: 'F2', medium: 'chat', value: 'Desk voicemail, call logged 00:07. "six... two... zero." EXT 620.', verified: false },
    { id: 'F3', medium: 'archive', value: 'Desk rota page, view-source comment, logged 03:58: EXT 977.', verified: true },
    { id: 'F4', medium: 'email', value: 'Mail headers, X-Desk-Ext, logged 01:19: EXT 158.', verified: false },
  ];
  const graph: CaseGraph = {
    seed: 0,
    caseId: NIGHT_DESK,
    fragments,
    gates: [
      { id: 'G1', requiredFacts: ['greeting'], unlocksFragment: 'F1', hint1: 'Say hello to the ally.', hint2: 'Tell them you are here.', solution: "hi wren19, i'm here" },
      { id: 'G2', requiredFacts: ['found:F1'], unlocksFragment: 'F2', hint1: 'Wait. The phone will ring.', hint2: 'Keep working the first group.', solution: 'report the first group to the ally' },
      { id: 'G3', requiredFacts: ['where-kept', 'found:F2'], unlocksFragment: 'F3', hint1: 'Ask where the log is kept.', hint2: 'View the page source.', solution: 'wren19, where is the log kept?' },
      { id: 'G4', requiredFacts: ['mail-ask', 'found:F2'], unlocksFragment: 'F4', hint1: 'Ask about the mail.', hint2: 'Open the headers.', solution: 'tally, is there any mail?' },
    ],
    contacts: [contact('ally', 'wren19'), contact('watcher', 'tally'), contact('gone', 'lowtide'), contact('voice', 'the-voice')],
    // Clock order, earliest call first: 00:07 voicemail, 01:19 mail, 02:41 fax, 03:58 archive.
    relayCode: '620-158-403-977',
    endings: [{ id: 'escape' }, { id: 'long-night' }, { id: 'unfinished' }],
  };
  for (const f of fragments) f.cue = fillAlly(HINTS[f.id]!.cue, graph);
  return graph;
}
