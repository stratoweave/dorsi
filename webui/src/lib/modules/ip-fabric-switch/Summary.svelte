<script lang="ts">
  import type { FabricSwitchDraft } from '$lib/modules/ip-fabric-switch/model';

  let { draft }: { draft: FabricSwitchDraft } = $props();
</script>

<div class="summary">
  <span class="summary__pill">{draft.fabric || 'no fabric'}</span>
  <span class="summary__pill">{draft.role}</span>
  {#if draft.id !== null}<span class="summary__pill">id {draft.id}</span>{/if}
  {#if draft.maintenance}<span class="summary__pill summary__pill--maintenance">maintenance</span>{/if}
  {#if draft.mock}<span class="summary__pill">mock</span>{/if}
</div>

<style>
  /* Plain facts separated by dots, not pills. */
  .summary {
    display: flex;
    flex-wrap: wrap;
    font-size: 13px;
    color: var(--sw-text-secondary);
  }

  .summary__pill + .summary__pill::before {
    content: '·';
    margin: 0 7px;
    color: var(--sw-text-muted);
  }

  .summary__pill--maintenance {
    color: var(--sw-warning);
  }
</style>
