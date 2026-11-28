// Always-available signals (R6.3, R6.4, task 11.5). Read once at start, kept in memory for the session.
// A missing value is replaced by a per-session invention from the seed, so it stays the same all session.
// Nothing here sends anything: no fetch, no beacon. The game only uses these in fiction.
import { seed as makePrng } from '../../core/case/prng.js';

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

export async function readSignals(env: SignalEnv, seed: number): Promise<Signals> {
  const r = makePrng(seed * 17 + 5); // fixed draw order: a missing value never shifts the others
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
