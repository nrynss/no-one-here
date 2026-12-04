// Pure helpers for the installer text. The component does the timing and the browser calls.
import { lookupCity } from '../../core/geo/lookup.js';

export const LABEL_WIDTH = 56;

export function padLine(label: string): string {
  return label + '.'.repeat(Math.max(2, LABEL_WIDTH - label.length - 1)) + ' ';
}

export function detectOs(ua: string): string {
  const chromium = /Chrome|Edg\//.test(ua);
  if (chromium && /Windows/.test(ua)) return 'Windows 2000 Professional';
  if (chromium && /Macintosh|Mac OS X/.test(ua)) return 'Mac OS X 10.1.3';
  return 'Windows 98 Second Edition';
}

/** The Night Desk installer checks the desk phone as well. The permission steps are the same in both cases. */
export const DESK_PHONE_STEP = { label: 'Checking desk phone', result: 'handset on hook, line live  ✓' } as const;

export const isDeskCase = (caseId?: string): boolean => caseId === 'night-desk';

export function modemLabel(effectiveType: string | undefined): string {
  if (effectiveType === '3g') return '33.6K V.34 detected';
  if (effectiveType === '2g' || effectiveType === 'slow-2g') return '14.4K V.32bis detected';
  return '56K V.90 detected';
}

export async function hasWebGpu(nav: { gpu?: { requestAdapter(): Promise<unknown> } }): Promise<boolean> {
  try {
    return !!nav.gpu && !!(await nav.gpu.requestAdapter());
  } catch {
    return false;
  }
}

export const LOCATION_TIMEOUT_MS = 4000;
/** How long the browser's own permission box may stay unanswered before the check moves on. */
export const LOCATION_PROMPT_WAIT_MS = 60000;

/**
 * Asks for the position and returns a city line, or undefined on deny, error or timeout. The position is never kept.
 * The 4 s clock starts when the permission box is answered (or at once when no box is needed), not before.
 */
export async function verifyExchange(
  geo: Pick<Geolocation, 'getCurrentPosition'> | undefined,
  lookup: typeof lookupCity = lookupCity,
  perms?: { query(d: { name: 'geolocation' }): Promise<{ state: string; onchange: unknown }> },
): Promise<string | undefined> {
  if (!geo) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pos = await new Promise<GeolocationPosition | undefined>((resolve) => {
    const arm = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => resolve(undefined), ms);
    };
    geo.getCurrentPosition(resolve, () => resolve(undefined), { timeout: LOCATION_TIMEOUT_MS });
    if (!perms) return arm(LOCATION_TIMEOUT_MS);
    perms.query({ name: 'geolocation' }).then(
      (st) => {
        if (st.state !== 'prompt') return arm(LOCATION_TIMEOUT_MS);
        arm(LOCATION_PROMPT_WAIT_MS);
        st.onchange = () => arm(LOCATION_TIMEOUT_MS);
      },
      () => arm(LOCATION_TIMEOUT_MS),
    );
  });
  clearTimeout(timer);
  if (!pos) return undefined;
  try {
    const p = await lookup(pos.coords.latitude, pos.coords.longitude);
    return `${p.city}, ${p.country}`;
  } catch {
    return undefined;
  }
}
