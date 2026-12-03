import { z } from 'zod';
import type { SaveState } from '../case/types.js';

export class SaveStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SaveStateError';
  }
}

const contactStateSchema = z.object({
  online: z.boolean(),
  lastSeen: z.string().nullable(),
  disappeared: z.boolean(),
});

const saveStateSchema = z.object({
  seed: z.number(),
  caseId: z.string().optional(),
  unlockedFragments: z.array(z.string()),
  shownFacts: z.array(z.string()),
  contactStates: z.record(z.string(), contactStateSchema),
  currentBeat: z.number(),
  endingReached: z.enum(['escape', 'long-night', 'unfinished']).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export function serialise(state: SaveState): string {
  return JSON.stringify(state);
}

export function deserialise(json: string): SaveState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    throw new SaveStateError(`Invalid JSON: ${(err as Error).message}`);
  }
  const result = saveStateSchema.safeParse(parsed);
  if (!result.success) {
    throw new SaveStateError(`Invalid SaveState: ${result.error.message}`);
  }
  return result.data as SaveState;
}
