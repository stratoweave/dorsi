<script lang="ts">
  // A state as a dot in its colour and a few words, after ConnectionDot of
  // fleetmgr (StratoWeave).
  import type { DeviceTone } from '$lib/core/devices/inventory';

  interface Props {
    tone: DeviceTone;
    text: string;
    /** The longer story, for a tooltip. */
    title?: string;
  }

  let { tone, text, title = '' }: Props = $props();
</script>

<span class="state {tone}" title={title || undefined}>
  <!-- The words say it, so a screen reader skips the dot. -->
  <span class="dot" aria-hidden="true"></span>
  <span class="text">{text}</span>
</span>

<style>
  .state {
    display: inline-flex;
    align-items: baseline;
    gap: 7px;
    white-space: nowrap;
  }

  .dot {
    flex: none;
    align-self: center;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
  }

  .text {
    color: var(--sw-text-primary);
  }

  .success {
    color: var(--sw-success);
  }

  .warning {
    color: var(--sw-warning);
  }

  .danger {
    color: var(--sw-danger);
  }

  .danger .text {
    color: var(--sw-danger);
  }

  /* Maintenance or no state yet: a ring, so it does not read as good or bad. */
  .muted {
    color: var(--sw-text-muted);
  }

  .muted .dot {
    background: none;
    border: 1.5px solid currentColor;
  }

  .muted .text {
    color: var(--sw-text-secondary);
  }
</style>
