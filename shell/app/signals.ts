// Always-available signals (R6.3, R6.4, task 11.5). Read once at start, kept in memory for the session.
// A missing value is replaced by an invention from a per-browser random seed (not the case seed), so it stays the same all session.
// Nothing here sends anything: no fetch, no beacon. The game only uses these in fiction.
import { seed as makePrng } from '../../core/case/prng.js';

/** One random number per browser, kept beside the save. It never leaves the tab. */
export const SIGNAL_SEED_KEY = 'thehum:signal-seed';

type SeedStore = { getItem(k: string): string | null; setItem(k: string, v: string): void };

/**
 * The seed for invented signal values. Not the case seed: with one live case, every player would get the
 * same invented city and device. Stable in this browser, so the invention stays the same all session.
 * A blocked store gives a seed for this page load only.
 */
export function browserSeed(store?: SeedStore, random: () => number = () => crypto.getRandomValues(new Uint32Array(1))[0]!): number {
  // An old caller may still pass the case seed (a number): it is ignored at run time, never used.
  const given: unknown = store;
  const st = typeof given === 'object' && given !== null ? (given as SeedStore) : typeof localStorage === 'object' ? localStorage : undefined;
  try {
    const stored = st?.getItem(SIGNAL_SEED_KEY);
    if (stored && /^\d{1,9}$/.test(stored)) return Number(stored);
    const n = random() % 1_000_000_000;
    st?.setItem(SIGNAL_SEED_KEY, String(n));
    return n;
  } catch {
    return random() % 1_000_000_000;
  }
}

export interface Signals {
  connection: string;
  deviceMemory: number;
  cores: number;
  screen: { w: number; h: number };
  localTime: string;
  timezone: string;
  visibility: string;
  language: string;
  touchPoints: number;
  darkMode: boolean;
  battery: number; // 0..1
  /** Times the player tried to close the tab. Counted, never blocked. */
  closeAttempts: number;
}

/** The browser objects read, so tests can pass fakes (and a bare environment). */
export interface SignalEnv {
  navigator?: {
    connection?: { effectiveType?: string };
    deviceMemory?: number;
    hardwareConcurrency?: number;
    language?: string;
    maxTouchPoints?: number;
    getBattery?: () => Promise<{ level: number }>;
  };
  screen?: { width?: number; height?: number };
  document?: { visibilityState?: string };
  matchMedia?: (q: string) => { matches: boolean };
  now?: () => Date;
}

const CONNECTIONS = ['4g', '3g', 'slow-2g'];
const LANGS = ['en-US', 'en-GB'];
const SIZES: [number, number][] = [[1024, 768], [1280, 800], [1366, 768]];

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** `store` is where the per-browser seed lives (localStorage in the app). It is never the case seed. */
export async function readSignals(env: SignalEnv, store?: SeedStore): Promise<Signals> {
  const r = makePrng(browserSeed(store) * 17 + 5); // fixed draw order: a missing value never shifts the others
  const inv = {
    connection: CONNECTIONS[r.nextInt(CONNECTIONS.length)]!,
    deviceMemory: [2, 4, 8][r.nextInt(3)]!,
    cores: [2, 4, 8][r.nextInt(3)]!,
    size: SIZES[r.nextInt(SIZES.length)]!,
    language: LANGS[r.nextInt(LANGS.length)]!,
    battery: (20 + r.nextInt(70)) / 100,
  };
  const nav = env.navigator;
  let battery = inv.battery;
  try {
    const b = await nav?.getBattery?.();
    if (b && typeof b.level === 'number' && b.level >= 0 && b.level <= 1) battery = b.level;
  } catch {
    // no battery API: keep the invented level
  }
  const when = env.now?.() ?? new Date();
  return {
    connection: nav?.connection?.effectiveType || inv.connection,
    deviceMemory: num(nav?.deviceMemory) ? nav.deviceMemory : inv.deviceMemory,
    cores: num(nav?.hardwareConcurrency) ? nav.hardwareConcurrency : inv.cores,
    screen: num(env.screen?.width) && num(env.screen?.height) ? { w: env.screen.width, h: env.screen.height } : { w: inv.size[0], h: inv.size[1] },
    localTime: when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    timezone: safeTimezone(),
    visibility: env.document?.visibilityState || 'visible',
    language: nav?.language || inv.language,
    touchPoints: typeof nav?.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0,
    darkMode: env.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true,
    battery,
    closeAttempts: 0,
  };
}

function safeTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** The date of the Night Desk mail headers. Fixed: only the time and the zone come from the player's tab. */
export const HEADER_DATE = 'Thu, 13 Dec 2001';

/**
 * The last hop of the Night Desk mail headers (spec Beat 4): the player's own time and time zone, signed seat-2.
 * `localTime` is the 12-hour string readSignals() produced; it is turned into 24-hour form. A missing or unreadable
 * value is invented from the per-browser seed (rule 6), so the hop never shows a blank. Nothing is sent anywhere.
 */
export function headerHop(s: Partial<Pick<Signals, 'localTime' | 'timezone'>> = {}, store?: SeedStore): string {
  const m = /^(\d{1,2}):(\d{2})(?:\s*([AP]M))?$/i.exec((s.localTime ?? '').trim());
  let h = m ? Number(m[1]) : NaN;
  let min = m ? Number(m[2]) : NaN;
  if (m?.[3]) h = (h % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0);
  if (!(h >= 0 && h < 24 && min >= 0 && min < 60)) {
    const r = makePrng(browserSeed(store) * 31 + 7);
    h = r.nextInt(24);
    min = r.nextInt(60);
  }
  const zone = s.timezone?.trim() || 'UTC';
  return `Received: from seat-2 by desk; ${HEADER_DATE} ${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')} (${zone})`;
}
