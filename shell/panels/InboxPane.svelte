<script lang="ts">
  import { onMount } from 'svelte';
  import { DEFAULT_ASSET_BASE, isAssetPath } from './archive/urls';
  import type { OpenRequest } from '../app/guided-types';
  import type { EmailItem, FaxItem, InboxTab } from './inbox/types';

  interface Props {
    emails?: EmailItem[];
    faxes?: FaxItem[];
    /** Message opened when the pane first shows (the reading background pre-opens one). */
    initialOpenEmailId?: string;
    assetBase?: string;
    /** Marks an item read. The parent owns the `unread` flag; this pane also hides the dot at once. */
    onread?: (kind: 'email' | 'fax', id: string) => void;
    /** [VIEW] on an attachment: the parent navigates ArchivePane to this in-fiction URL. */
    onviewattachment?: (url: string) => void;
    /** Opens this message (and the INBOX tab) when `n` changes. For a message that has just arrived. */
    openRequest?: { n: number; id: string; kind?: OpenRequest['kind'] } | null;
    /** Any open, from a request or a click. */
    onopened?: (kind: OpenRequest['kind'], id: string) => void;
    /** Shown under a voicemail transcript ("who to tell"). Authored text from the shell. */
    whoToTell?: string;
    /** The player themselves clicked a tab or a message (not an arrival). Ends the NEW MAIL line. */
    onseen?: () => void;
    /** [ VIEW HEADERS ] was pressed. The parent may add the last hop to this message's `headers`. */
    onviewheaders?: (id: string) => void;
  }

  let {
    emails = [],
    faxes = [],
    initialOpenEmailId,
    assetBase = DEFAULT_ASSET_BASE,
    onread,
    onviewattachment,
    openRequest = null,
    onopened,
    whoToTell = '',
    onseen,
    onviewheaders,
  }: Props = $props();

  let tab = $state<InboxTab>('inbox');
  let openEmail = $state<string | undefined>(untrackedInitial());
  let openFax = $state<string | undefined>();
  let seen = $state<Record<string, true>>({});
  let headersOpen = $state<Record<string, true>>({});

  function untrackedInitial() {
    return initialOpenEmailId;
  }

  // A message that starts open counts as read: tell the parent once after mount.
  onMount(() => {
    if (openEmail) {
      mark('email', openEmail);
      onopened?.('mail', openEmail);
    }
  });

  let lastRequest = 0;
  $effect(() => {
    const r = openRequest;
    if (!r || r.n === lastRequest) return;
    lastRequest = r.n;
    // A fax request switches to the FAX tab and opens the row in one step.
    if (r.kind === 'fax') {
      tab = 'fax';
      showFax(r.id);
    } else {
      tab = 'inbox';
      showEmail(r.id);
    }
  });

  const isUnread = (key: string, flag?: boolean) => !!flag && !seen[key];
  const unreadEmails = $derived(emails.filter((e) => isUnread('e:' + e.id, e.unread)).length);
  const unreadFaxes = $derived(faxes.filter((f) => isUnread('f:' + f.id, f.unread)).length);
  const email = $derived(emails.find((e) => e.id === openEmail));
  const fax = $derived(faxes.find((f) => f.id === openFax));

  function mark(kind: 'email' | 'fax', id: string) {
    const key = (kind === 'email' ? 'e:' : 'f:') + id;
    if (!seen[key]) {
      seen[key] = true;
      onread?.(kind, id);
    }
  }
  const TABS: InboxTab[] = ['inbox', 'fax'];
  function onTabKey(e: KeyboardEvent) {
    const i = TABS.indexOf(tab);
    let next = i;
    if (e.key === 'ArrowRight') next = (i + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (i + TABS.length - 1) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    else return;
    e.preventDefault();
    tab = TABS[next];
    document.getElementById('inbox-tab-' + tab)?.focus();
  }
  function showEmail(id: string) {
    openEmail = id;
    mark('email', id);
    onopened?.('mail', id);
  }
  function showFax(id: string) {
    openFax = id;
    mark('fax', id);
    onopened?.('fax', id);
  }
</script>

<section class="inbox" aria-label="INBOX">
  <div class="tabs" role="tablist">
    <button type="button" role="tab" id="inbox-tab-inbox" aria-controls="inbox-panel" tabindex={tab === 'inbox' ? 0 : -1} onkeydown={onTabKey} aria-selected={tab === 'inbox'} class="tab" class:active={tab === 'inbox'} onclick={() => (onseen?.(), (tab = 'inbox'))}>
      INBOX{#if unreadEmails > 0}<span class="badge">[{unreadEmails}]</span>{/if}
    </button>
    <button type="button" role="tab" id="inbox-tab-fax" aria-controls="inbox-panel" tabindex={tab === 'fax' ? 0 : -1} onkeydown={onTabKey} aria-selected={tab === 'fax'} class="tab" class:active={tab === 'fax'} onclick={() => (onseen?.(), (tab = 'fax'))}>
      FAX{#if unreadFaxes > 0}<span class="badge">[{unreadFaxes}]</span>{/if}
    </button>
  </div>

  <div id="inbox-panel" role="tabpanel" aria-labelledby={'inbox-tab-' + tab} class="tabpanel" class:faxtab={tab === 'fax'}>
  {#if tab === 'inbox'}
    <ul class="list" aria-label="Messages">
      {#each emails as m (m.id)}
        <li>
          <button type="button" class="row" class:open={m.id === openEmail} onclick={() => (onseen?.(), showEmail(m.id))}>
            <span class="dot" aria-label={isUnread('e:' + m.id, m.unread) ? 'unread' : undefined}>{isUnread('e:' + m.id, m.unread) ? '●' : ' '}</span>
            <span class="from">{m.from}</span>
            <span class="date">{m.date}</span>
            <span class="subject" title={m.subject}>{m.subject}{#if m.attachments?.length}<span class="att" title="Attachment"> [ATT]</span>{/if}</span>
          </button>
        </li>
      {/each}
    </ul>
    <div class="viewer" class:empty={!email} data-testid="email-body">
      {#if email}
        <pre class="headers">FROM:    {email.from}
TO:      {email.to ?? 'you'}
DATE:    {email.date}
SUBJECT: {email.subject}</pre>
        {#if email.transcript}
          <pre class="text transcript" data-testid="transcript">{email.transcript}</pre>
          {#if whoToTell}<p class="whotell" data-testid="who-to-tell">{whoToTell}</p>{/if}
        {/if}
        {#if email.headers?.length}
          {#if headersOpen[email.id]}
            <pre class="text raw-headers" data-testid="raw-headers">{email.headers.join('\n')}</pre>
          {:else}
            <button type="button" class="view" onclick={() => ((headersOpen[email.id] = true), onviewheaders?.(email.id))}>[ VIEW HEADERS ]</button>
          {/if}
        {/if}
        <pre class="text">{email.body}</pre>
        {#each email.attachments ?? [] as att (att.url)}
          <div class="attachment">
            <span class="att-name">{att.name}</span>
            <button type="button" class="view" onclick={() => onviewattachment?.(att.url)}>[VIEW]</button>
          </div>
        {/each}
      {/if}
    </div>
  {:else}
    <ul class="list" aria-label="Faxes">
      {#each faxes as f (f.id)}
        <li>
          <button type="button" class="row" class:open={f.id === openFax} onclick={() => (onseen?.(), showFax(f.id))}>
            <span class="dot" aria-label={isUnread('f:' + f.id, f.unread) ? 'unread' : undefined}>{isUnread('f:' + f.id, f.unread) ? '●' : ' '}</span>
            <span class="from">{f.sender}</span>
            <span class="date">{f.date}</span>
            <span class="subject" title={f.title}>{f.title}</span>
          </button>
        </li>
      {/each}
    </ul>
    <div class="viewer" class:empty={!fax} data-testid="fax-viewer">
      {#if fax}
        {#if isAssetPath(fax.imageSrc, assetBase)}
          <div class="fax">
            <img src={fax.imageSrc} alt={fax.alt ?? fax.title} />
            <div class="scan" aria-hidden="true"></div>
          </div>
        {:else}
          <p class="missing">TRANSMISSION ERROR — NO IMAGE</p>
        {/if}
      {/if}
    </div>
  {/if}
  </div>
</section>

<style>
  .inbox {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--panel-bg);
    color: var(--text);
    font: 1rem/1.4 'Courier New', 'Courier', monospace;
  }
  .tabs {
    display: flex;
    gap: var(--s1);
    padding: var(--s1) var(--s1) 0;
  }
  .tab {
    min-height: var(--row-h);
    font: 1.25rem/1 'VT323', 'Courier New', monospace;
    color: var(--text-dim);
    border: var(--bevel-w) solid;
    border-radius: 0;
    padding: 0 var(--s3);
    cursor: pointer;
    background: var(--bg);
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
  }
  .tab:hover {
    color: var(--text);
  }
  .tab.active {
    color: var(--text);
    background: var(--panel-bg);
    border-color: var(--bevel-hi) var(--bevel-lo) var(--bevel-lo) var(--bevel-hi);
  }
  .tab:active {
    padding-top: 1px;
  }
  .badge {
    color: var(--accent);
    margin-left: var(--s1);
  }
  .tabpanel {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    border-bottom: var(--bevel-w) solid var(--panel-edge);
  }
  /* Fax tab: the list stays short so the scan gets the body. */
  .faxtab .list {
    flex: 0 1 auto;
    max-height: 30%;
  }
  .row {
    display: grid;
    grid-template-columns: 1rem minmax(0, 1fr) auto;
    column-gap: var(--s2);
    align-items: baseline;
    width: 100%;
    min-height: calc(var(--row-h) * 2);
    box-sizing: border-box;
    padding: var(--s1) var(--s2);
    text-align: left;
    background: transparent;
    color: var(--text);
    border: 0;
    border-bottom: var(--bevel-w) solid var(--bevel-lo);
    border-radius: 0;
    font: inherit;
    cursor: pointer;
  }
  .row:hover {
    background: var(--panel-edge);
  }
  .row:active {
    background: var(--bevel-lo);
    padding-top: calc(var(--s1) + 1px);
  }
  .row.open {
    background: var(--bevel-lo);
  }
  .dot {
    color: var(--accent);
  }
  .from,
  .subject {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .subject {
    grid-column: 2 / 4;
  }
  .date {
    font-size: 0.8125rem;
    color: var(--text-dim);
  }
  .att {
    color: var(--text-dim);
  }
  .tabpanel .viewer.empty {
    display: none; /* the list takes the room until something is opened */
  }
  .viewer {
    flex: 0 0 40%;
    min-height: 40%;
    overflow-y: auto;
    padding: var(--s2);
    background: var(--bg);
  }
  .faxtab .viewer {
    flex: 1 1 0;
    padding: 0;
    overflow: hidden;
  }
  .headers,
  .text {
    margin: 0 0 var(--s2);
    font-family: 'Courier New', 'Courier', monospace;
    font-size: 1rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .headers {
    font-size: 0.8125rem;
    color: var(--text-dim);
  }
  .transcript {
    padding-bottom: var(--s1);
    border-bottom: var(--bevel-w) solid var(--panel-edge);
  }
  .whotell {
    margin: 0 0 var(--s2);
    color: var(--accent);
  }
  .attachment {
    display: flex;
    gap: var(--s2);
    align-items: center;
    min-height: var(--row-h);
    padding: var(--s1) var(--s2);
    border: var(--bevel-w) solid var(--panel-edge);
  }
  .view {
    background: transparent;
    color: var(--accent);
    border: var(--bevel-w) solid;
    border-color: var(--bevel-hi) var(--bevel-lo) var(--bevel-lo) var(--bevel-hi);
    border-radius: 0;
    padding: 0 var(--s2);
    font: inherit;
    cursor: pointer;
  }
  .view:hover {
    background: var(--panel-edge);
  }
  .view:active {
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
    padding-top: 1px;
  }
  .fax {
    position: relative;
    width: 100%;
    height: 100%;
  }
  .fax img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    image-rendering: auto;
  }
  .scan {
    position: absolute;
    inset: 0;
    pointer-events: none;
    --scan: color-mix(in srgb, var(--bg) 15%, transparent);
    background: repeating-linear-gradient(to bottom, var(--scan) 0, var(--scan) 2px, transparent 2px, transparent 4px);
  }
  .missing {
    margin: var(--s2);
    color: var(--alert);
  }
</style>
