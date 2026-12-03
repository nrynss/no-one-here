/**
 * Reading-background dossier for the Night Desk: the documents the player reads while the weights restore.
 * Same shape as shell/reading/dossier.ts, so ReadingBackground takes either. Pure data, no model.
 *
 * Content rules (checked by dossier-night-desk.test.ts):
 *  - no case fragment, no relay group, no decoy extension (those belong to the unlock contracts and the artefacts);
 *  - every address ends in `.invalid`;
 *  - only wren19 and tally appear. lowtide is not in any list before its blip (spec section 15, beat 1);
 *  - nothing names seat two or the player (the reveal is told once, at FA7);
 *  - every chat log stops in the middle of a sentence;
 *  - nothing in it is changed by the contact-string filter.
 * The two pages are the shipped files public/artefacts/night-desk/{forum-thread-1213,shutdown-notice}.html.
 */
import type { EmailItem } from '../panels/inbox/types';
import type { Contact, Message } from '../panels/comms/types';
import { FICTION_HOST, NIGHT_DESK } from '../app/artefacts';

export const ND_FORUM_URL = `${FICTION_HOST}/${NIGHT_DESK}/forum-thread-1213.html`;

export const ND_CLOSURE_ID = 'dossier-nd-closure';
export const ND_PRESS_ID = 'dossier-nd-press';

export const ND_EMAILS: EmailItem[] = [
  {
    id: ND_CLOSURE_ID,
    from: 'ops@thehum.invalid',
    to: 'night-desk-volunteers@thehum.invalid',
    date: '14 Dec 2001 09:12 EST',
    subject: 'Night Desk closure - Overtone Interactive',
    body: `Dear Night Desk volunteers,

Overtone Interactive has closed the volunteer hotline with
immediate effect, as of the night of 13 December 2001.

The desk phone has been taken off the exchange. Please do not
ring it. Please do not wait by it.

The rota is withdrawn. The log kept on the last shift will be
collected from the desk by the office.

Thank you for the nights.

  - Overtone Interactive Operations`,
  },
  {
    id: ND_PRESS_ID,
    from: 'press@thehum.invalid',
    to: 'editors@thehum.invalid',
    date: '7 Oct 2001 10:00 EST',
    subject: 'A NIGHT LINE FOR PLAYERS - clipping',
    body: `CLIPPING - autumn 2001

Stuck at two in the morning? One small studio has an answer
that is a person, not a web page.

Overtone Interactive runs a hint hotline for THE HUM, staffed
by volunteers from its own community, every night from eleven
until five. It is a plain phone on a plain desk with two chairs.

"One chair is for whoever is on shift," a volunteer told us.
"The other one stays empty, for whoever rings next."

[scan quality: poor. the rest of the column is cut off at the fold]`,
  },
];

const OFFLINE_2001: Record<string, string> = {
  wren19: '14 Dec 2001 04:58',
  tally: '14 Dec 2001 04:41',
};

/** Both volunteers are offline, with a 2001 last-seen time. */
export const ND_CONTACTS: Contact[] = Object.entries(OFFLINE_2001).map(([handle, lastSeen]) => ({ handle, online: false, lastSeen }));

const m = (handle: string, time: string, text: string): Message => ({ handle, time, text, fromPlayer: false });

/** Frozen logs. Each thread's last line stops in the middle of a sentence. */
export const ND_LOGS: Record<string, Message[]> = {
  wren19: [
    m('wren19', '11:52 PM', 'quiet one tonight. kettle is on.'),
    m('wren19', '11:58 PM', 'if the phone goes, let it ring out. then pick up. that is the whole rule.'),
    m('wren19', '4:55 AM', 'i wrote it all in the log. somebody should keep the log. when i go the chair will be'),
  ],
  tally: [
    m('tally', '11:30 PM', 'roll call. one on shift.'),
    m('tally', '11:31 PM', 'that is what i wrote on the rota. one. i can see the page now and it says'),
  ],
};

/** What ReadingBackground shows for a case. */
export interface Dossier {
  forumUrl: string;
  /** Serves the archive pages. Omitted: the archive pane fetches the shipped files. */
  fetchPage?: (assetPath: string) => Promise<string>;
  emails: EmailItem[];
  openEmailId: string;
  contacts: Contact[];
  logs: Record<string, Message[]>;
}

export const NIGHT_DESK_DOSSIER: Dossier = {
  forumUrl: ND_FORUM_URL,
  emails: ND_EMAILS,
  openEmailId: ND_CLOSURE_ID,
  contacts: ND_CONTACTS,
  logs: ND_LOGS,
};
