/**
 * Reading-background dossier (task 10.7): the in-fiction documents the player reads while the
 * model weights restore. Pure data, no network, no model. Written to the horror rules in
 * kiroween-fiction-bible.md Part 2: dread not gore, absence over noise, fictional people only.
 *
 * Content rules (checked by reading.test.ts):
 *  - no case fragment, relay code or ledger hint (those belong to the unlock contracts);
 *  - every address ends in `.invalid`;
 *  - community handles are the three fiction handles only;
 *  - nothing in it is changed by the contact-string filter.
 */
import type { EmailItem } from '../panels/inbox/types';
import type { Contact, Message } from '../panels/comms/types';
import { FORUM_THREAD_URL } from '../app/artefacts';
import { fictionToAsset } from '../panels/archive/urls';

// The same page as public/artefacts/wakefield/forum-thread-0417.html. The text is kept inline so the
// reading background needs no request while the weights restore; reading.test.ts checks the two agree.
export const FORUM_URL = FORUM_THREAD_URL;
export const DOWNLOAD_URL = 'http://archive.thehum.invalid/client/download.html';

const PAGE_STYLE = `
  body { background: #c0c0c0; color: #000; font-family: Verdana, Arial, sans-serif; font-size: 12px; margin: 6px; }
  table.post { width: 100%; border: 1px solid #404040; background: #e8e8e8; margin-bottom: 6px; }
  td.who { width: 120px; background: #d0d0d0; vertical-align: top; padding: 6px; font-size: 11px; }
  td.what { padding: 6px; vertical-align: top; }
  h1 { font-size: 16px; background: #000080; color: #fff; padding: 4px; margin: 0 0 6px 0; }
  .crumb { font-size: 11px; margin-bottom: 6px; }
  .quiet { color: #606060; font-size: 11px; }
  .gone { color: #800000; }
`;

export const FORUM_HTML = `<html><head><title>lost media: THE HUM (2001)</title><style>${PAGE_STYLE}</style></head><body>
<div class="crumb"><a href="${FORUM_URL}">LOSTMEDIA BOARD</a> &gt; Games &gt; Unfinished &gt; <b>THE HUM (Overtone, 2001) - anyone still have the client?</b></div>
<h1>THE HUM (Overtone, 2001) - anyone still have the client?</h1>
<table class="post"><tr>
<td class="who"><b>night_archivist</b><br>Member<br>Posts: 212<br><span class="quiet">posted 3 a.m.</span></td>
<td class="what">Overtone's site is gone and so is the publisher's page for it. The game phoned people at home. It faxed them. It sent instant messages at hours nobody was awake to send them.<br><br>
The last community logs stop in the middle of a sentence. Nobody has said why. Has anyone kept a copy of the client?</td></tr></table>
<table class="post"><tr>
<td class="who"><b>Anonymous</b><br>Guest<br><span class="quiet">posted 3 a.m.</span></td>
<td class="what">I played. I was one of the ones who could hear it. You do not forget it.<br><br>
There was a moderator, torch042, who was kind to everybody. He said he would finish the case that weekend. After that weekend his name stayed on the member list. It still shows as online some nights.</td></tr></table>
<table class="post"><tr>
<td class="who"><b>Anonymous</b><br>Guest<br><span class="quiet">posted 4 a.m.</span></td>
<td class="what">Someone told me m0xie was the one who found the number at the end. I do not know if that is true. I know nobody has heard from m0xie since.<br><br>
Do not go looking for the old accounts. They do not answer, and that is fine. It is when they do.</td></tr></table>
<table class="post"><tr>
<td class="who"><b>night_archivist</b><br>Member<br><span class="quiet">posted 4 a.m.</span></td>
<td class="what">I found it. A client, version 2.4.1, from an old mirror. The installer is odd. It asks you to verify your local exchange.<br><br>
Download: <a href="${DOWNLOAD_URL}">THE HUM client v2.4.1 (mirror)</a><br>
<span class="quiet">No one has reported a problem with it. No one has reported anything at all.</span></td></tr></table>
<p class="quiet">This thread has been quiet for a long time. <span class="gone">1 member viewing.</span></p>
</body></html>`;

export const DOWNLOAD_HTML = `<html><head><title>THE HUM client</title><style>${PAGE_STYLE}</style></head><body>
<h1>THE HUM client v2.4.1</h1>
<p>Mirror copy. File size unchanged since 2002.</p>
<p>If you are reading this inside the client, you already have it.</p>
<p class="quiet"><a href="${FORUM_URL}">Back to the thread</a></p>
</body></html>`;

/** Serves the dossier's two pages. Anything else is a 404, which ArchivePane shows as a dead link. */
export function fetchDossierPage(assetPath: string): Promise<string> {
  const pages: Record<string, string> = {
    [fictionToAsset(FORUM_URL)!]: FORUM_HTML,
    [fictionToAsset(DOWNLOAD_URL)!]: DOWNLOAD_HTML,
  };
  const html = pages[assetPath];
  return html === undefined ? Promise.reject(new Error('404')) : Promise.resolve(html);
}

export const CLOSURE_ID = 'dossier-closure';
export const PRESS_ID = 'dossier-press';

export const DOSSIER_EMAILS: EmailItem[] = [
  {
    id: CLOSURE_ID,
    from: 'pr@thehum.invalid',
    to: 'thehum-community@thehum.invalid',
    date: '14 Mar 2002 09:41 EST',
    subject: 'Studio Closure - Overtone Interactive',
    body: `            [ELECTRONIC FARTS]
            [  PUBLISHING   ]

Dear THE HUM Community,

It is with regret that Electronic Farts announces the immediate
closure of Overtone Interactive, effective today, 14 March 2002.

THE HUM will not be completed. The case will not be resolved.
The servers will go dark at midnight EST on 15 March 2002.

We know this is not what any of us wanted.

Thank you for playing.

  - Electronic Farts Publishing
    New York / Los Angeles`,
  },
  {
    id: PRESS_ID,
    from: 'press@thehum.invalid',
    to: 'editors@thehum.invalid',
    date: '7 Sep 2001 10:00 EST',
    subject: 'THE HUM - PRESS KIT',
    body: `CLIPPING - "THE YEAR'S GAMES TO WATCH", autumn 2001 preview

Freelancer. Halo. Black & White. And one more name that no one
could quite describe to us: THE HUM.

Overtone Interactive will not say what it is. Players say it
telephones their homes. They say it faxes. They say it writes
to them late at night, and that it already knew their names.

"This is the one that changes everything," a tester told us.
We asked what he meant. He said he could still hear it.

Overtone would only say the game "does not end when you log off."

[scan quality: poor. lower edge of the page missing]`,
  },
];

const OFFLINE_2002: Record<string, string> = {
  torch042: '14 Mar 2002 21:02',
  spectre: '14 Mar 2002 20:47',
  m0xie: '9 Mar 2002 02:14',
};

/** Every community handle is offline, with a 2002 last-seen time (10.11). */
export const DOSSIER_CONTACTS: Contact[] = Object.entries(OFFLINE_2002).map(([handle, lastSeen]) => ({
  handle,
  online: false,
  lastSeen,
}));

const m = (handle: string, time: string, text: string): Message => ({ handle, time, text, fromPlayer: false });

/** Frozen logs. Each thread's last line stops in the middle of a sentence. */
export const DOSSIER_LOGS: Record<string, Message[]> = {
  torch042: [
    m('torch042', '8:55 PM', 'evening all. quiet in here tonight.'),
    m('torch042', '8:56 PM', 'do not worry about the servers. i have spoken to them.'),
    m('torch042', '9:01 PM', 'we are very nearly there. one more evening and the case is done, i promise you that.'),
    m('torch042', '9:02 PM', 'stay where you are. i will be right back with the last of it, and then'),
  ],
  spectre: [
    m('spectre', '8:40 PM', 'someone is reading these.'),
    m('spectre', '8:41 PM', 'not us. someone else.'),
    m('spectre', '8:47 PM', 'if the line goes quiet do not wait for it to come back. it does not come back the same. it comes back as if'),
  ],
  m0xie: [
    m('m0xie', '2:08 AM', 'i have it. all of it. the last group was in the one place nobody looked.'),
    m('m0xie', '2:11 AM', 'i am going to post it. then i am going to dial it.'),
    m('m0xie', '2:14 AM', 'does anyone else hear that it sounds like someone is breathing on the'),
  ],
};
