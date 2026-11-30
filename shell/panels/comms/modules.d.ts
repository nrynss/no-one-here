// Specific patterns (not '*.svelte') so these never clash with other ambient declarations.
// Ambient modules cannot use relative imports, so the shapes of comms/types.ts are repeated here.
declare module '*/CommsPane.svelte' {
  import type { Component } from 'svelte';
  type Contact = { handle: string; online: boolean; lastSeen?: string };
  type ChatAction = { label: string; kind: 'fax' | 'mail' | 'archive'; id: string };
  type Message = { handle: string; time: string; text: string; fromPlayer: boolean; action?: ChatAction };
  type Props = {
    contacts: Contact[];
    initialMessages?: Record<string, Message[]>;
    activeHandle?: string;
    inputVisible?: boolean;
    micState?: 'off' | 'starting' | 'idle' | 'listening' | 'paused' | 'denied' | 'error';
    onmic?: () => void;
    mailWaiting?: boolean;
    onmailseen?: () => void;
    locked?: boolean;
    activeSpeaker?: string;
    onattempt?: () => void;
    onsubmit?: (text: string, handle: string) => void;
    onselect?: (handle: string) => void;
    onaction?: (action: ChatAction) => void;
    onhint?: () => void;
    hintLine?: string;
  };
  type Exports = {
    appendToken(handle: string, token: string): void;
    endMessage(handle: string): void;
    addMessage(m: Message): void;
    showTyping(handle: string): void;
    hideTyping(handle: string): void;
    notify(text: string): void;
    clearNotice(text: string): void;
    offerAction(handle: string, action: ChatAction): void;
  };
  const C: Component<Props, Exports>;
  export default C;
}
declare module '*/SurveillancePanel.svelte' {
  import type { Component } from 'svelte';
  type Props = { open: boolean; onerror?: (e: unknown) => void };
  const C: Component<Props>;
  export default C;
}
