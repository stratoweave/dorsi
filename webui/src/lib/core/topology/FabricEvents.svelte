<script lang="ts">
  import EmptyState from '$lib/core/ui/EmptyState.svelte';
  import SegmentedControl from '$lib/core/ui/SegmentedControl.svelte';

  import { ago, eventItem, eventKindLabel, eventStatusLabel, eventTone } from '$lib/core/topology/events';

  import type { FabricEvent } from '$lib/core/topology/events';

  let { events, fabric = '' }: { events: FabricEvent[]; fabric?: string } = $props();

  type Filter = 'all' | 'links' | 'servers' | 'overlay';
  const FILTERS: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'links', label: 'Fabric links' },
    { value: 'servers', label: 'Servers' },
    { value: 'overlay', label: 'Overlay' }
  ];
  const SHOWN = 12;

  let filter = $state<Filter>('all');
  let expanded = $state(false);

  function matches(event: FabricEvent, which: Filter): boolean {
    if (which === 'links') return event.kind === 'fabric-link';
    if (which === 'servers') return event.kind === 'server-link' || event.kind === 'lag';
    if (which === 'overlay') return event.kind === 'network' || event.kind === 'vrf' || event.kind === 'lag';
    return true;
  }

  let filtered = $derived(events.filter((event) => matches(event, filter)).reverse());
  let visible = $derived(expanded ? filtered : filtered.slice(0, SHOWN));
  let now = $derived(events.length >= 0 ? Date.now() : 0);
</script>

<div class="events card">
  <div class="events__head">
    <span class="events__count">
      {events.length === 0 ? 'No changes yet' : `${events.length} change${events.length === 1 ? '' : 's'} since DORSI started`}{fabric ? ` · ${fabric}` : ''}
    </span>
    {#if events.length > 0}
      <SegmentedControl ariaLabel="Which events" options={FILTERS} value={filter} onchange={(value: Filter) => { filter = value; expanded = false; }} />
    {/if}
  </div>

  {#if events.length === 0}
    <EmptyState compact icon="check" title="Nothing has changed" description="DORSI records here every time a link, server link, network, VRF or LAG goes down, comes back or loses its state." />
  {:else if filtered.length === 0}
    <p class="events__none">No changes of this kind.</p>
  {:else}
    <ol class="events__list">
      {#each visible as event (event.id)}
        {@const tone = eventTone(event)}
        <li class="event event--{tone}">
          <time class="event__time" datetime={event.time} title={event.time.replace('T', ' ').replace('Z', ' UTC')}>{ago(event.time, now)}</time>
          <span class="event__kind">{eventKindLabel(event)}</span>
          <span class="event__item">{eventItem(event)}</span>
          <span class="event__change">
            <span class="event__status">{eventStatusLabel(event)}</span>
            <span class="event__value event__value--{eventTone({ ...event, new: event.old, old: '' })}">{event.old}</span>
            <span class="event__arrow" aria-label="to">→</span>
            <span class="event__value event__value--{tone}">{event.new}</span>
          </span>
        </li>
      {/each}
    </ol>
    {#if filtered.length > SHOWN}
      <button class="btn btn-secondary btn-sm events__more" type="button" onclick={() => (expanded = !expanded)}>
        {expanded ? 'Show fewer' : `Show all ${filtered.length}`}
      </button>
    {/if}
  {/if}
</div>

<style>
  .events {
    display: grid;
    gap: 10px;
    padding: 12px 16px;
  }

  .events__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .events__count {
    font-size: 13px;
    color: var(--sw-text-secondary);
  }

  .events__none {
    margin: 0;
    font-size: 13px;
    color: var(--sw-text-muted);
  }

  .events__list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
  }

  .event {
    display: grid;
    grid-template-columns: 84px 92px minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    padding: 7px 10px;
    border-left: 3px solid var(--sw-border-default);
    font-size: 13px;
  }

  .event + .event {
    border-top: 1px solid var(--sw-border-subtle);
  }

  .event--good {
    border-left-color: var(--sw-success);
  }

  .event--bad {
    border-left-color: rgb(var(--sw-danger-rgb) / 0.9);
  }

  .event__time {
    color: var(--sw-text-muted);
    font-variant-numeric: tabular-nums;
  }

  .event__kind {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--sw-text-muted);
  }

  .event__item {
    font-family: var(--sw-font-mono);
    color: var(--sw-text-primary);
    overflow-wrap: anywhere;
  }

  .event__change {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    white-space: nowrap;
  }

  .event__status {
    color: var(--sw-text-secondary);
  }

  .event__value {
    font-family: var(--sw-font-mono);
    font-weight: 600;
    color: var(--sw-text-secondary);
  }

  .event__value--good {
    color: var(--sw-success);
  }

  .event__value--bad {
    color: var(--sw-danger);
  }

  .event__arrow {
    color: var(--sw-text-muted);
  }

  .events__more {
    justify-self: start;
  }

  @media (max-width: 720px) {
    .event {
      grid-template-columns: 1fr auto;
    }

    .event__kind {
      display: none;
    }
  }
</style>
