<script lang="ts">
  import ArchivePane from '../panels/ArchivePane.svelte';
  import CommsPane from '../panels/CommsPane.svelte';
  import InboxPane from '../panels/InboxPane.svelte';
  import {
    CLOSURE_ID,
    DOSSIER_CONTACTS,
    DOSSIER_EMAILS,
    DOSSIER_LOGS,
    FORUM_URL,
    fetchDossierPage,
  } from './dossier';
  import type { Dossier } from './dossier-night-desk';

  // Wakefield's documents unless the case brings its own (Night Desk: dossier-night-desk.ts).
  const WAKEFIELD: Dossier = {
    forumUrl: FORUM_URL,
    fetchPage: fetchDossierPage,
    emails: DOSSIER_EMAILS,
    openEmailId: CLOSURE_ID,
    contacts: DOSSIER_CONTACTS,
    logs: DOSSIER_LOGS,
  };

  interface Props {
    /** True once every worker has posted `ready`. Starts the fade-out. */
    ready?: boolean;
    /** Fade length in ms. Ignored (no fade at all) under prefers-reduced-motion. */
    fadeMs?: number;
    /** Called once, after the dossier has gone. The parent (App, G11) then starts Beat 2. */
    onfaded?: () => void;
    /** The documents to read. Wakefield's when omitted. */
    dossier?: Dossier;
  }

  let { ready = false, fadeMs = 1500, onfaded, dossier = WAKEFIELD }: Props = $props();

  let gone = $state(false);
  let fading = $state(false);
  let done = false;

  const reducedMotion = () =>
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  $effect(() => {
    if (!ready || done) return;
    const finish = () => {
      done = true;
      gone = true;
      onfaded?.();
    };
    if (reducedMotion() || fadeMs <= 0) {
      finish();
      return;
    }
    fading = true;
    const t = setTimeout(finish, fadeMs);
    return () => clearTimeout(t);
  });
</script>

{#if !gone}
  <div
    class="reading"
    class:fading
    style:--fade-ms={fadeMs + 'ms'}
    data-testid="reading-background"
    aria-label="Case archive"
    inert={fading}
  >
    <div class="archive"><ArchivePane startUrl={dossier.forumUrl} fetchPage={dossier.fetchPage} /></div>
    <div class="inbox"><InboxPane emails={dossier.emails} initialOpenEmailId={dossier.openEmailId} /></div>
    <div class="comms">
      <CommsPane contacts={dossier.contacts} initialMessages={dossier.logs} inputVisible={false} />
    </div>
  </div>
{/if}

<style>
  .reading {
    display: grid;
    grid-template-columns: 1.4fr 1fr;
    grid-template-rows: 1fr 1fr;
    gap: 0.25rem;
    height: 100%;
    opacity: 1;
    transition: opacity var(--fade-ms, 1500ms) linear;
  }
  .reading.fading {
    opacity: 0;
  }
  .archive {
    grid-row: 1 / 3;
    min-height: 0;
  }
  .inbox,
  .comms {
    min-height: 0;
  }
  @media (prefers-reduced-motion: reduce) {
    .reading {
      transition: none;
    }
  }
</style>
