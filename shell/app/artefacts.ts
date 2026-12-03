// Where the authored artefacts live. Every path the game requests comes from here, so a move
// of the files changes one constant. The files sit in public/artefacts/wakefield/ (G14b).
//
// Two spellings of the same place:
//  - an asset path is what the browser fetches (same origin, under DEFAULT_ASSET_BASE);
//  - a fiction URL is what the player sees in the archive pane; ArchivePane maps it back with
//    fictionToAsset(), so `http://archive.thehum.invalid/wakefield/x.html` is `/artefacts/wakefield/x.html`.
import { DEFAULT_ASSET_BASE, fictionToAsset, isAssetPath } from '../panels/archive/urls.js';

/** Case WAKEFIELD is seed 0 (core/case/generator.ts). Other seeds have no authored artefacts. */
export const WAKEFIELD_SEED = 0;

export const WAKEFIELD_DIR = 'wakefield';
export const WAKEFIELD_BASE = `${DEFAULT_ASSET_BASE}${WAKEFIELD_DIR}/`;
export const FICTION_HOST = 'http://archive.thehum.invalid';

const asset = (file: string): string => `${WAKEFIELD_BASE}${file}`;
const fiction = (file: string): string => `${FICTION_HOST}/${WAKEFIELD_DIR}/${file}`;

/** The Night Desk (episode 2) is also seed 0, so a seed alone never says which case. Use the caseId. */
export const NIGHT_DESK = 'night-desk';
export const isNightDesk = (caseId?: string): boolean => caseId === NIGHT_DESK;
export const NIGHT_DESK_BASE = `${DEFAULT_ASSET_BASE}${NIGHT_DESK}/`;
const ndAsset = (file: string): string => `${NIGHT_DESK_BASE}${file}`;
const ndFiction = (file: string): string => `${FICTION_HOST}/${NIGHT_DESK}/${file}`;

export const FAX_F1 = asset('fax-f1.png');
export const VOICEMAIL_F2 = asset('voicemail-f2.mp3');
export const EMAIL_COLD_OPEN = asset('emails/torch042-cold-open.txt');
export const EMAIL_SITE_POINTER = asset('emails/torch042-site-pointer.txt');
export const ARCHIVE_F3_FILE = 'case-files-f3.html';
export const ARCHIVE_F3_URL = fiction(ARCHIVE_F3_FILE);
export const REVEAL_THREAD_URL = fiction('reveal-thread.html');
export const FORUM_THREAD_URL = fiction('forum-thread-0417.html');

export const FAX_F1_ND = ndAsset('fax-f1.png');
export const VOICEMAIL_F2_ND = ndAsset('voicemail-f2.mp3');
export const EMAIL_COLD_OPEN_ND = ndAsset('emails/wren19-cold-open.txt');
export const EMAIL_DESK_PAGE_ND = ndAsset('emails/wren19-desk-page.txt');
export const EMAIL_SHIFT_SWAP_ND = ndAsset('emails/seat2-shift-swap.txt');
export const ARCHIVE_F3_URL_ND = ndFiction('desk-rota.html');
export const REVEAL_THREAD_URL_ND = ndFiction('reveal-thread.html');

/** The reveal thread is WAKEFIELD's own file (or the Night Desk's with its caseId); other seeds have none to open. */
export const revealThreadFor = (seed: number, caseId?: string): string | null => (isNightDesk(caseId) ? REVEAL_THREAD_URL_ND : seed === WAKEFIELD_SEED ? REVEAL_THREAD_URL : null);

/** Files the game itself requests. The path test checks each exists in public/ and passes isAssetPath. */
export const REQUESTED_ASSETS: readonly string[] = [FAX_F1, VOICEMAIL_F2, EMAIL_COLD_OPEN, EMAIL_SITE_POINTER, fictionToAsset(ARCHIVE_F3_URL)!, fictionToAsset(REVEAL_THREAD_URL)!];

/** Files the Night Desk requests (same check as REQUESTED_ASSETS). */
export const NIGHT_DESK_REQUESTED_ASSETS: readonly string[] = [FAX_F1_ND, VOICEMAIL_F2_ND, EMAIL_COLD_OPEN_ND, EMAIL_DESK_PAGE_ND, EMAIL_SHIFT_SWAP_ND, fictionToAsset(ARCHIVE_F3_URL_ND)!, fictionToAsset(REVEAL_THREAD_URL_ND)!];

/** Seeds other than WAKEFIELD have no authored files; their fax/archive items carry text and a missing image. */
export const GENERATED_BASE = `${DEFAULT_ASSET_BASE}generated/`;

export { isAssetPath };
