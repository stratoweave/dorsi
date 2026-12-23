<script lang="ts">
  import { formatFabricLinkEndpoints } from '$lib/modules/ip-fabric-link/model';

  import type { FabricLinkDraft } from '$lib/modules/ip-fabric-link/model';

  let { draft }: { draft: FabricLinkDraft } = $props();
</script>

<div class="summary">
  <span class="summary__pill">{draft.fabric || 'no fabric'}</span>
  <span class="summary__pill">{formatFabricLinkEndpoints(draft)}</span>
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
