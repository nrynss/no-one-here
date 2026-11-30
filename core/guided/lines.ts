// Authored one-line replies for the guided path: an acknowledgement, a reply to a plausible but
// incomplete guess, and the flat line a contact says when the floor accepts a finding.
// All three come from nudges.json. They are never model output, so no digit may appear in them.
import data from '../case/seeds/wakefield/nudges.json' with { type: 'json' };

type Role = 'ally' | 'watcher' | 'gone';
const roleOf = (role: string): Role => (role === 'watcher' || role === 'gone' ? role : 'ally');

export const ackLine = (role: string): string => data.ack[roleOf(role)];
export const partialLine = (role: string): string => data.partial[roleOf(role)];
export const floorLine = (role: string): string => data.floor[roleOf(role)];

/** Every string above, for the tests. */
export const guidedLineTexts = (): string[] => [...Object.values(data.ack), ...Object.values(data.partial), ...Object.values(data.floor)];
