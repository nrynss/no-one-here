import type { Fragment } from '../core/case/types.js';

export interface Turn {
  role: 'contact' | 'player';
  content: string;
}

export interface GenerateOpts {
  characterCard: string;
  conversationHistory: Turn[];
  authorisedFragment?: Fragment; // set by core when a gate just unlocked
  maxTokens: number; // <= 60
}

export interface CastEngine {
  ready(): Promise<void>;
  /** Set by the shell to follow the weights download, 0 to 1. Optional: mocks never call it. */
  onProgress?: (fraction: number) => void;
  generate(opts: GenerateOpts): AsyncGenerator<string>; // token stream
  dispose(): void;
}
