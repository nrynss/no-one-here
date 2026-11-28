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

export const FAX_F1 = asset('fax-f1.png');
export const VOICEMAIL_F2 = asset('voicemail-f2.mp3');
export const EMAIL_COLD_OPEN = asset('emails/torch042-cold-open.txt');
export const EMAIL_SITE_POINTER = asset('emails/torch042-site-pointer.txt');
export const ARCHIVE_F3_FILE = 'case-files-f3.html';
export const ARCHIVE_F3_URL = fiction(ARCHIVE_F3_FILE);
export const REVEAL_THREAD_URL = fiction('reveal-thread.html');
export const FORUM_THREAD_URL = fiction('forum-thread-0417.html');

/** The reveal thread is WAKEFIELD's own file; other seeds have none to open. */
export const revealThreadFor = (seed: number): string | null => (seed === WAKEFIELD_SEED ? REVEAL_THREAD_URL : null);

/** Files the game itself requests. The path test checks each exists in public/ and passes isAssetPath. */
export const REQUESTED_ASSETS: readonly string[] = [FAX_F1, VOICEMAIL_F2, EMAIL_COLD_OPEN, EMAIL_SITE_POINTER, fictionToAsset(ARCHIVE_F3_URL)!, fictionToAsset(REVEAL_THREAD_URL)!];

/** Seeds other than WAKEFIELD have no authored files; their fax/archive items carry text and a missing image. */
export const GENERATED_BASE = `${DEFAULT_ASSET_BASE}generated/`;

export { isAssetPath };
