<script lang="ts">
  import StatusPill from '$lib/core/ui/StatusPill.svelte';

  import type { FabricImpact, ImpactLevel } from '$lib/core/topology/impact';
  import type { StatusTone } from '$lib/core/ui/tones';

  let {
    impact,
    fabric = '',
    meters = true
  }: {
    impact: FabricImpact;
    fabric?: string;
    /** Without them, such as under the overview's line of health, which has them already. */
    meters?: boolean;
  } = $props();

  const HEADLINE: Record<ImpactLevel, { tone: StatusTone; label: string; text: string }> = {
    none: { tone: 'success', label: 'Full redundancy', text: 'Every switch and server has all its paths.' },
    degraded: { tone: 'warning', label: 'Degraded', text: 'Traffic flows, but some paths are lost.' },
    outage: { tone: 'danger', label: 'Outage', text: 'Part of the fabric or a server is cut off.' },
    unknown: { tone: 'neutral', label: 'No live state', text: 'No link reports its state, so the impact cannot be judged.' }
  };

  let headline = $derived(HEADLINE[impact.level]);
  let uplinkTotal = $derived(impact.uplinks.reduce((sum, cap) => sum + cap.total, 0));
  let uplinkWorking = $derived(impact.uplinks.reduce((sum, cap) => sum + cap.working, 0));
  let serversOk = $derived(impact.servers.filter((server) => server.reach === 'ok').length);
  let serversSingle = $derived(impact.servers.filter((server) => server.reach === 'degraded').length);
  let serversCut = $derived(impact.servers.filter((server) => server.reach === 'cut-off').length);

  function meterTone(working: number, total: number): string {
    if (total === 0 || working === total) return 'ok';
    return working === 0 ? 'bad' : 'warn';
  }
</script>

<section class="impact card" aria-label={`Fabric health${fabric ? ` of ${fabric}` : ''}`}>
  <div class="impact__head">
    <StatusPill tone={headline.tone} label={headline.label} />
    <span class="impact__text">{headline.text}</span>
    {#if fabric}<span class="impact__fabric">{fabric}</span>{/if}
  </div>

  {#if meters && impact.level !== 'unknown'}
    <div class="impact__meters">
      {#each impact.tiers as tier (tier.role)}
        {@render meter(tier.label[0].toUpperCase() + tier.label.slice(1), tier.working, tier.total, 'carry traffic')}
      {/each}
      {@render meter('Uplinks', uplinkWorking, uplinkTotal, 'working')}
      {#if impact.servers.length > 0}
        <div class="meter">
          <span class="meter__label">Servers</span>
          <span class="meter__value">
            <span class="meter__num meter__num--{serversCut > 0 ? 'bad' : serversSingle > 0 ? 'warn' : 'ok'}">{serversOk}/{impact.servers.length}</span>
            with all links{#if serversSingle > 0}, {serversSingle} lost redundancy{/if}{#if serversCut > 0}, <strong class="meter__cut">{serversCut} cut off</strong>{/if}
          </span>
          <span class="meter__bar" aria-hidden="true">
            <span class="meter__fill meter__fill--ok" style:width={`${(100 * serversOk) / impact.servers.length}%`}></span>
            <span class="meter__fill meter__fill--warn" style:width={`${(100 * serversSingle) / impact.servers.length}%`}></span>
            <span class="meter__fill meter__fill--bad" style:width={`${(100 * serversCut) / impact.servers.length}%`}></span>
          </span>
        </div>
      {/if}
    </div>
  {/if}

  {#if impact.lines.length > 0}
    <ul class="impact__lines">
      {#each impact.lines as line (line.text)}
        <li class="impact__line impact__line--{line.level}">{line.text}</li>
      {/each}
    </ul>
  {/if}
</section>

{#snippet meter(label: string, working: number, total: number, what: string)}
  <div class="meter">
    <span class="meter__label">{label}</span>
    <span class="meter__value"><span class="meter__num meter__num--{meterTone(working, total)}">{working}/{total}</span> {what}</span>
    <span class="meter__bar" aria-hidden="true">
      <span class="meter__fill meter__fill--{meterTone(working, total)}" style:width={`${total === 0 ? 0 : (100 * working) / total}%`}></span>
    </span>
  </div>
{/snippet}

<style>
  .impact {
    display: grid;
    gap: 14px;
    padding: 14px 16px;
  }

  .impact__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .impact__text {
    font-size: 13px;
    color: var(--sw-text-secondary);
  }

  .impact__fabric {
    margin-left: auto;
    font-size: 12px;
    color: var(--sw-text-muted);
  }

  .impact__meters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 12px;
  }

  .meter {
    display: grid;
    gap: 4px;
  }

  .meter__label {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--sw-text-muted);
  }

  .meter__value {
    font-size: 13px;
    color: var(--sw-text-secondary);
  }

  .meter__num {
    font-family: var(--sw-font-mono);
    font-weight: 700;
    font-size: 15px;
    margin-right: 2px;
  }

  .meter__num--ok {
    color: var(--sw-success);
  }

  .meter__num--warn {
    color: var(--sw-warning);
  }

  .meter__num--bad,
  .meter__cut {
    color: var(--sw-danger);
  }

  .meter__bar {
    display: flex;
    height: 6px;
    border-radius: 3px;
    overflow: hidden;
    background: rgb(var(--sw-navy-rgb) / 0.8);
    border: 1px solid var(--sw-border-subtle);
  }

  .meter__fill {
    height: 100%;
  }

  .meter__fill--ok {
    background: var(--sw-success);
  }

  .meter__fill--warn {
    background: var(--sw-warning);
  }

  .meter__fill--bad {
    background: var(--sw-danger);
  }

  .impact__lines {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 6px;
  }

  .impact__line {
    padding-left: 12px;
    border-left: 3px solid var(--sw-border-default);
    font-size: 13px;
    color: var(--sw-text-primary);
  }

  .impact__line--degraded {
    border-left-color: var(--sw-warning);
  }

  .impact__line--outage {
    border-left-color: var(--sw-danger);
  }
</style>
