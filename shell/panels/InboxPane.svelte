<script lang="ts">
  import { DEFAULT_ASSET_BASE, isAssetPath } from './archive/urls';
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
  }

  let {
    emails = [],
    faxes = [],
    initialOpenEmailId,
    assetBase = DEFAULT_ASSET_BASE,
    onread,
    onviewattachment,
  }: Props = $props();

  let tab = $state<InboxTab>('inbox');
  let openEmail = $state<string | undefined>(untrackedInitial());
  let openFax = $state<string | undefined>();
  // A message that starts open counts as read.
  let seen = $state<Record<string, true>>(untrackedInitial() ? { ['e:' + untrackedInitial()]: true } : {});

  function untrackedInitial() {
    return initialOpenEmailId;
  }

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
  function showEmail(id: string) {
    openEmail = id;
    mark('email', id);
  }
  function showFax(id: string) {
    openFax = id;
    mark('fax', id);
  }
</script>

<section class="inbox" aria-label="INBOX">
  <div class="tabs" role="tablist">
    <button type="button" role="tab" aria-selected={tab === 'inbox'} class="tab" class:active={tab === 'inbox'} onclick={() => (tab = 'inbox')}>
      INBOX{#if unreadEmails > 0}<span class="badge">[{unreadEmails}]</span>{/if}
    </button>
    <button type="button" role="tab" aria-selected={tab === 'fax'} class="tab" class:active={tab === 'fax'} onclick={() => (tab = 'fax')}>
      FAX{#if unreadFaxes > 0}<span class="badge">[{unreadFaxes}]</span>{/if}
    </button>
  </div>

  {#if tab === 'inbox'}
    <ul class="list" aria-label="Messages">
      {#each emails as m (m.id)}
        <li>
          <button type="button" class="row" class:open={m.id === openEmail} onclick={() => showEmail(m.id)}>
            <span class="dot" aria-label={isUnread('e:' + m.id, m.unread) ? 'unread' : undefined}>{isUnread('e:' + m.id, m.unread) ? '●' : ' '}</span>
            <span class="from">{m.from}</span>
            <span class="subject">{m.subject}{#if m.attachments?.length}<span class="att" title="Attachment"> [ATT]</span>{/if}</span>
            <span class="date">{m.date}</span>
          </button>
        </li>
      {/each}
    </ul>
    <div class="viewer" data-testid="email-body">
      {#if email}
        <pre class="headers">FROM:    {email.from}
TO:      {email.to ?? 'you'}
DATE:    {email.date}
SUBJECT: {email.subject}</pre>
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
          <button type="button" class="row" class:open={f.id === openFax} onclick={() => showFax(f.id)}>
            <span class="dot" aria-label={isUnread('f:' + f.id, f.unread) ? 'unread' : undefined}>{isUnread('f:' + f.id, f.unread) ? '●' : ' '}</span>
            <span class="from">{f.sender}</span>
            <span class="subject">{f.title}</span>
            <span class="date">{f.date}</span>
          </button>
        </li>
      {/each}
    </ul>
    <div class="viewer" data-testid="fax-viewer">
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
</section>

<style>
  .inbox {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--panel-bg);
    color: var(--text);
    border: 1px solid var(--panel-edge);
    font-family: 'Courier New', 'Courier', monospace;
    font-size: 12px;
  }
  .tabs {
    display: flex;
    gap: 2px;
    padding: 2px 2px 0;
  }
  .tab {
    font-family: 'Fixedsys Excelsior', 'Courier New', monospace;
    font-size: 12px;
    color: var(--text);
    border: 1px solid;
    border-radius: 0;
    padding: 2px 10px;
    cursor: pointer;
    background: var(--bg);
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
  }
  .tab.active {
    background: var(--panel-bg);
    border-color: var(--bevel-hi) var(--bevel-lo) var(--bevel-lo) var(--bevel-hi);
  }
  .badge {
    color: var(--accent);
    margin-left: 4px;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    height: 160px;
    flex: none;
    overflow-y: auto;
    border-bottom: 1px solid var(--panel-edge);
  }
  .row {
    display: grid;
    grid-template-columns: 14px 200px 1fr auto;
    gap: 6px;
    align-items: center;
    width: 100%;
    height: 20px;
    padding: 0 4px;
    text-align: left;
    background: transparent;
    color: var(--text);
    border: 0;
    border-radius: 0;
    font: inherit;
    cursor: pointer;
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
  .date {
    color: var(--text-dim);
  }
  .att {
    color: var(--text-dim);
  }
  .viewer {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 6px;
    background: var(--bg);
  }
  .headers,
  .text {
    margin: 0 0 8px;
    font-family: 'Courier New', 'Courier', monospace;
    white-space: pre-wrap;
  }
  .headers {
    color: var(--text-dim);
  }
  .text {
    font-size: 12px;
  }
  .attachment {
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 3px 6px;
    border: 1px solid var(--panel-edge);
  }
  .view {
    background: transparent;
    color: var(--accent);
    border: 0;
    font: inherit;
    cursor: pointer;
  }
  .fax {
    position: relative;
    width: 100%;
  }
  .fax img {
    display: block;
    width: 100%;
    height: auto;
  }
  .scan {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: repeating-linear-gradient(to bottom, rgba(0, 0, 0, 0.15) 0, rgba(0, 0, 0, 0.15) 2px, transparent 2px, transparent 4px);
  }
  .missing {
    color: var(--alert);
  }
</style>
