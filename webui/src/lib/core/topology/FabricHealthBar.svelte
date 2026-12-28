<script lang="ts">
  import StatusPill from '$lib/core/ui/StatusPill.svelte';

  import type { FabricImpact, ImpactLevel } from '$lib/core/topology/impact';
  import type { StatusTone } from '$lib/core/ui/tones';

  // One line for the head of the overview: the verdict, and how much of each tier works.
  // FabricImpact.svelte has the whole story; the Problems dialog shows it.
  let { impact, fabric = '' }: { impact: FabricImpact; fabric?: string } = $props();

  const HEADLINE: Record<ImpactLevel, { tone: StatusTone; label: string; text: string }> = {
    none: { tone: 'success', label: 'Full redundancy', text: 'Every switch and server has all its paths' },
    degraded: { tone: 'warning', label: 'Degraded', text: 'Traffic flows, but some paths are lost' },
    outage: { tone: 'danger', label: 'Outage', text: 'Part of the fabric or a server is cut off' },
    unknown: { tone: 'neutral', label: 'No live state', text: 'No link reports its state' }
  };

  type Meter = { label: string; working: number; total: number; title: string };

  let headline = $derived(HEADLINE[impact.level]);
  let meters = $derived.by((): Meter[] => {
    if (impact.level === 'unknown') return [];
    const out: Meter[] = impact.tiers.map((tier) => ({
      label: tier.label[0].toUpperCase() + tier.label.slice(1),
      working: tier.working,
      total: tier.total,
      title: `${tier.working} of ${tier.total} ${tier.label} carry traffic`
    }));
    const uplinks = impact.uplinks.reduce((sum, cap) => ({ working: sum.working + cap.working, total: sum.total + cap.total }), { working: 0, total: 0 });
    out.push({ label: 'Uplinks', ...uplinks, title: `${uplinks.working} of ${uplinks.total} uplinks work` });
    if (impact.servers.length > 0) {
      const ok = impact.servers.filter((server) => server.reach === 'ok').length;
      out.push({ label: 'Servers', working: ok, total: impact.servers.length, title: `${ok} of ${impact.servers.length} servers have all their links` });
    }
    return out;
  });
  let cutOff = $derived(impact.servers.some((server) => server.reach === 'cut-off'));

  function tone(meter: Meter): string {
    if (meter.total === 0 || meter.working === meter.total) return 'ok';
    if (meter.label === 'Servers') return cutOff ? 'bad' : 'warn';
    return meter.working === 0 ? 'bad' : 'warn';
  }
</script>

<div class="health" aria-label={`Fabric health${fabric ? ` of ${fabric}` : ''}`}>
  {#if fabric}<span class="health__fabric">{fabric}</span>{/if}
  <span class="health__verdict" title={headline.text}><StatusPill tone={headline.tone} label={headline.label} /></span>
  {#if meters.length > 0}
    <ul class="health__meters">
      {#each meters as meter (meter.label)}
        <li title={meter.title}>
          <span class="health__label">{meter.label}</span>
          <span class="health__num health__num--{tone(meter)}">{meter.working}/{meter.total}</span>
        </li>
      {/each}
    </ul>
  {:else}
    <span class="health__text">{headline.text}</span>
  {/if}
</div>

<style>
  /* The verdict keeps its coloured badge here, where the other pages use a
     plain dot and words (app.css .pill). */
  .health__verdict :global(.pill) {
    gap: 6px;
    font-size: 11px;
    font-weight: 500;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--sw-bg-elevated);
    color: var(--sw-text-secondary);
    border: 1px solid var(--sw-border-subtle);
  }

  .health__verdict :global(.pill .dot) {
    width: 6px;
    height: 6px;
    background: currentColor;
  }

  .health__verdict :global(.pill.success) {
    background: var(--sw-success-dim);
    color: var(--sw-success);
    border-color: rgb(var(--sw-success-rgb) / 0.25);
  }

  .health__verdict :global(.pill.warning) {
    background: var(--sw-warning-dim);
    color: var(--sw-warning);
    border-color: rgb(var(--sw-warning-rgb) / 0.25);
  }

  .health__verdict :global(.pill.danger) {
    background: var(--sw-danger-dim);
    color: var(--sw-danger);
    border-color: rgb(var(--sw-danger-rgb) / 0.25);
  }

  .health {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 14px;
    min-width: 0;
  }

  .health__fabric {
    font-family: var(--sw-font-mono);
    font-size: 12px;
    font-weight: 600;
    color: var(--sw-text-secondary);
  }

  .health__text {
    font-size: 13px;
    color: var(--sw-text-secondary);
  }

  .health__meters {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .health__meters li {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
  }

  .health__label {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--sw-text-muted);
  }

  .health__num {
    font-family: var(--sw-font-mono);
    font-size: 13px;
    font-weight: 700;
  }

  .health__num--ok {
    color: var(--sw-success);
  }

  .health__num--warn {
    color: var(--sw-warning);
  }

  .health__num--bad {
    color: var(--sw-danger);
  }
</style>
