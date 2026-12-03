<script lang="ts">
  // The camera feed goes to a <video> only. Frames are never read, recorded or sent.
  // The parent sets `open` at the Beat 7 grant and clears it at the Escape ending.
  let { open, onerror, label = 'TRACKING [ CAM — FEED 01 ]' }: { open: boolean; onerror?: (e: unknown) => void; label?: string } = $props();

  let video = $state<HTMLVideoElement>();
  let live = $state(false);

  $effect(() => {
    if (!open || !video) return;
    let cancelled = false;
    let stream: MediaStream | undefined;
    const el = video;
    navigator.mediaDevices
      .getUserMedia({ video: true })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        el.srcObject = s;
        live = true;
      })
      .catch((e) => onerror?.(e)); // denied or unavailable: panel stays hidden
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
      live = false;
    };
  });
</script>

{#if open}
  <!-- Hidden until a stream is live, so a denied camera never shows a panel. -->
  <aside class="cam" hidden={!live} aria-label="Camera feed">
    <header><span class="dot" aria-hidden="true">●</span> {label}</header>
    <div class="view">
      <video bind:this={video} autoplay muted playsinline></video>
      <div class="scan" aria-hidden="true"></div>
    </div>
  </aside>
{/if}

<style>
  .cam {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    border: var(--bevel-w) solid;
    border-color: var(--bevel-lo) var(--bevel-hi) var(--bevel-hi) var(--bevel-lo);
    font-family: 'VT323', 'Courier New', monospace;
    color: var(--text);
  }
  .cam[hidden] {
    display: none;
  }
  header {
    height: 1.25rem;
    line-height: 1.25rem;
    padding: 0 var(--s1);
    font-size: 1.125rem;
    background: var(--panel-bg);
    white-space: nowrap;
  }
  .dot {
    color: var(--signal); /* a live camera: the one place signal red belongs */
    animation: blink 1s steps(1) infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .dot {
      animation: none;
    }
  }
  .view {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  video {
    width: 100%;
    height: 100%;
    object-fit: cover;
    filter: saturate(0.3) contrast(1.1);
  }
  .scan {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: repeating-linear-gradient(
      to bottom,
      rgba(0, 0, 0, 0.12) 0,
      rgba(0, 0, 0, 0.12) 1px,
      transparent 1px,
      transparent 3px
    );
  }
</style>
