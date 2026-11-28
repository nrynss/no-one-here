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
  generate(opts: GenerateOpts): AsyncGenerator<string>; // token stream
  dispose(): void;
}
