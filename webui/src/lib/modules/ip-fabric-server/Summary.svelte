<script lang="ts">
  import type { FabricServerDraft } from '$lib/modules/ip-fabric-server/model';

  let { draft }: { draft: FabricServerDraft } = $props();
  let leaves = $derived(Array.from(new Set(draft.links.map((link) => link.switch).filter(Boolean))));
</script>

<div class="summary">
  <span class="summary__pill">{draft.fabric || 'no fabric'}</span>
  <span class="summary__pill">{draft.profile}</span>
  {#if leaves.length > 0}<span class="summary__pill">{leaves.join(', ')}</span>{/if}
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
</style>
