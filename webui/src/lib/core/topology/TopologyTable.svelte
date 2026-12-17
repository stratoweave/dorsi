<script lang="ts">
  import { ago } from '$lib/core/topology/events';
  import {
    fabricLinkRows,
    formatDuration,
    matchesQuery,
    serverLinkRows,
    sortRows
  } from '$lib/core/topology/table';
  import SegmentedControl from '$lib/core/ui/SegmentedControl.svelte';
  import StatusPill from '$lib/core/ui/StatusPill.svelte';
  import { appHref } from '$lib/core/util/nav';

  import type { Snippet } from 'svelte';
  import type { CablingStatus, LinkStatus, TopologyGraph } from '$lib/core/topology/model';
  import type { FabricLinkRow, SeenNeighbor, ServerLinkRow, SortState } from '$lib/core/topology/table';
  import type { StatusTone } from '$lib/core/ui/tones';

  let {
    graph,
    note = '',
    lead,
    showFabric = false
  }: {
    graph: TopologyGraph;
    note?: string;
    /** At the start of the toolbar, such as the switch between the views. */
    lead?: Snippet;
    /** Names the fabric, when there are several. */
    showFabric?: boolean;
  } = $props();

  type Scope = 'all' | 'attention';
  type FabricKey = 'lower' | 'upper' | 'interfaces' | 'bgp' | 'cabling' | 'changes' | 'lowerSees' | 'upperSees';
  type ServerKey = 'server' | 'leaf' | 'interface' | 'lag' | 'cabling' | 'leafSees' | 'networks';

  // Worst first when sorted ascending
  const STATUS_ORDER: Record<string, number> = { down: 0, unknown: 1, up: 2 };
  const CABLING_ORDER: Record<string, number> = { mismatch: 0, 'no-neighbor': 1, unknown: 2, ok: 3 };

  const FABRIC_COLUMNS: Record<FabricKey, (row: FabricLinkRow) => unknown> = {
    lower: (row) => `${row.lowerSwitch} ${row.lowerPort}`,
    upper: (row) => `${row.upperSwitch} ${row.upperPort}`,
    interfaces: (row) => STATUS_ORDER[row.linkStatus],
    bgp: (row) => STATUS_ORDER[row.bgpStatus] * 1e9 - (row.bgpDownSeconds ?? 0),
    cabling: (row) => (row.cablingStatus ? CABLING_ORDER[row.cablingStatus] : null),
    // Most changes first when sorted ascending
    changes: (row) => -row.changes,
    lowerSees: (row) => row.lowerSees?.text,
    upperSees: (row) => row.upperSees?.text
  };

  const SERVER_COLUMNS: Record<ServerKey, (row: ServerLinkRow) => unknown> = {
    server: (row) => `${row.server} ${row.serverPort}`,
    leaf: (row) => `${row.leaf} ${row.leafPort}`,
    interface: (row) => STATUS_ORDER[row.linkStatus],
    lag: (row) => (row.lagStatus ? STATUS_ORDER[row.lagStatus] : null),
    cabling: (row) => (row.cablingStatus ? CABLING_ORDER[row.cablingStatus] : null),
    leafSees: (row) => row.leafSees?.text,
    networks: (row) => row.networks
  };

  let scope = $state<Scope>('all');
  let query = $state('');
  let fabricSort = $state<SortState<FabricKey> | null>(null);
  let serverSort = $state<SortState<ServerKey> | null>(null);

  let fabricRows = $derived(fabricLinkRows(graph));
  let serverRows = $derived(serverLinkRows(graph));
  let attentionCount = $derived(
    fabricRows.filter((row) => row.rank === 0).length + serverRows.filter((row) => row.rank === 0).length
  );

  let shownFabric = $derived(
    sortRows(
      fabricRows.filter(
        (row) =>
          (scope === 'all' || row.rank === 0) &&
          matchesQuery([row.lowerSwitch, row.lowerPort, row.upperSwitch, row.upperPort, row.lowerSees?.text, row.upperSees?.text], query)
      ),
      fabricSort,
      FABRIC_COLUMNS,
      (row) => `${row.lowerSwitch} ${row.lowerPort}`
    )
  );
  let shownServer = $derived(
    sortRows(
      serverRows.filter(
        (row) =>
          (scope === 'all' || row.rank === 0) &&
          matchesQuery([row.server, row.serverPort, row.leaf, row.leafPort, row.networks, row.lag, row.leafSees?.text], query)
      ),
      serverSort,
      SERVER_COLUMNS,
      (row) => `${row.server} ${row.leaf}`
    )
  );

  let scopeOptions = $derived([
    { value: 'all' as Scope, label: `All (${fabricRows.length + serverRows.length})` },
    { value: 'attention' as Scope, label: `Needs attention (${attentionCount})` }
  ]);

  function nextSort<K extends string>(current: SortState<K> | null, key: K): SortState<K> | null {
    if (current?.key !== key) return { key, ascending: true };
    // Ascending, descending, then back to the default order
    return current.ascending ? { key, ascending: false } : null;
  }

  function ariaSort<K extends string>(current: SortState<K> | null, key: K): 'ascending' | 'descending' | 'none' {
    if (current?.key !== key) return 'none';
    return current.ascending ? 'ascending' : 'descending';
  }

  function statusTone(status: LinkStatus | ''): StatusTone {
    return status === 'up' ? 'success' : status === 'down' ? 'danger' : 'neutral';
  }

  function statusLabel(status: LinkStatus): string {
    return status === 'unknown' ? 'no state' : status;
  }

  function cablingTone(status: CablingStatus): StatusTone {
    if (status === 'ok') return 'success';
    if (status === 'mismatch') return 'danger';
    if (status === 'no-neighbor') return 'warning';
    return 'neutral';
  }
</script>

{#snippet sortHeader(label: string, active: boolean, ascending: boolean, onclick: () => void)}
  <button class="ttable__sort" type="button" {onclick}>
    {label}
    <span class="ttable__arrow" class:ttable__arrow--active={active} aria-hidden="true">{active ? (ascending ? '▲' : '▼') : '↕'}</span>
  </button>
{/snippet}

{#snippet fabricTh(key: FabricKey, label: string)}
  <th scope="col" aria-sort={ariaSort(fabricSort, key)}>
    {@render sortHeader(label, fabricSort?.key === key, fabricSort?.ascending ?? true, () => (fabricSort = nextSort(fabricSort, key)))}
  </th>
{/snippet}

{#snippet serverTh(key: ServerKey, label: string)}
  <th scope="col" aria-sort={ariaSort(serverSort, key)}>
    {@render sortHeader(label, serverSort?.key === key, serverSort?.ascending ?? true, () => (serverSort = nextSort(serverSort, key)))}
  </th>
{/snippet}

{#snippet end(device: string, port: string, href: string | null)}
  {#if href}
    <a class="ttable__end" href={appHref(href)}>{device}</a>
  {:else}
    <span class="ttable__end">{device}</span>
  {/if}
  <span class="ttable__port">{port}</span>
{/snippet}

{#snippet sees(neighbor: SeenNeighbor | null)}
  {#if neighbor}
    <span class="ttable__sees" class:ttable__sees--wrong={!neighbor.expected} title={neighbor.expected ? 'The other end of the link' : 'Not the other end of the link'}>
      {neighbor.text}
    </span>
  {:else}
    <span class="ttable__none">—</span>
  {/if}
{/snippet}

{#snippet cabling(status: CablingStatus)}
  {#if status}
    <StatusPill tone={cablingTone(status)} label={status === 'no-neighbor' ? 'no neighbor' : status} />
  {:else}
    <span class="ttable__none">—</span>
  {/if}
{/snippet}

<div class="ttable">
  <div class="ttable__controls">
    {@render lead?.()}
    {#if showFabric}
      <span class="pill"><span class="dot"></span>{graph.fabric}</span>
    {/if}
    <SegmentedControl ariaLabel="Rows" options={scopeOptions} value={scope} onchange={(next) => (scope = next)} />
    <label class="ttable__search">
      <span class="sr-only">Filter the links of {graph.fabric}</span>
      <input type="search" bind:value={query} placeholder="Filter by switch, server, port or network" />
    </label>
  </div>

  <section class="ttable__section" aria-label={`Fabric links of ${graph.fabric}`}>
    <h3>Fabric links <span class="ttable__count">{shownFabric.length}{shownFabric.length !== fabricRows.length ? ` of ${fabricRows.length}` : ''}</span></h3>
    <div class="card">
      <div class="card-body no-pad ttable__scroll">
        <table>
          <thead>
            <tr>
              {@render fabricTh('lower', 'Lower end')}
              {@render fabricTh('upper', 'Upper end')}
              {@render fabricTh('interfaces', 'Interfaces')}
              {@render fabricTh('bgp', 'eBGP')}
              {@render fabricTh('cabling', 'Cabling')}
              {@render fabricTh('changes', 'Changes')}
              {@render fabricTh('lowerSees', 'Lower end sees')}
              {@render fabricTh('upperSees', 'Upper end sees')}
            </tr>
          </thead>
          <tbody>
            {#each shownFabric as row (row.id)}
              <tr class:ttable__row--bad={row.rank === 0}>
                <td>{@render end(row.lowerSwitch, row.lowerPort, row.href)}</td>
                <td>{@render end(row.upperSwitch, row.upperPort, null)}</td>
                <td><StatusPill tone={statusTone(row.linkStatus)} label={statusLabel(row.linkStatus)} /></td>
                <td>
                  <StatusPill tone={statusTone(row.bgpStatus)} label={statusLabel(row.bgpStatus)} />
                  {#if row.bgpStatus === 'down' && row.bgpDownSeconds !== null}
                    <span class="ttable__since">for {formatDuration(row.bgpDownSeconds)}</span>
                  {/if}
                </td>
                <td>{@render cabling(row.cablingStatus)}</td>
                <td>
                  {#if row.changes > 0}
                    <span class="ttable__changes" class:ttable__changes--many={row.changes >= 4} title={`Last change at ${row.lastChange.replace('T', ' ').replace('Z', ' UTC')}`}>{row.changes}</span>
                    <span class="ttable__since">{ago(row.lastChange)}</span>
                  {:else}
                    <span class="ttable__since">none</span>
                  {/if}
                </td>
                <td>{@render sees(row.lowerSees)}</td>
                <td>{@render sees(row.upperSees)}</td>
              </tr>
            {:else}
              <tr><td class="ttable__empty" colspan="8">{fabricRows.length === 0 ? 'No fabric links.' : 'No fabric link matches.'}</td></tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>
  </section>

  {#if serverRows.length > 0}
    <section class="ttable__section" aria-label={`Server links of ${graph.fabric}`}>
      <h3>Server links <span class="ttable__count">{shownServer.length}{shownServer.length !== serverRows.length ? ` of ${serverRows.length}` : ''}</span></h3>
      <div class="card">
        <div class="card-body no-pad ttable__scroll">
          <table>
            <thead>
              <tr>
                {@render serverTh('server', 'Server')}
                {@render serverTh('leaf', 'Leaf')}
                {@render serverTh('interface', 'Interface')}
                {@render serverTh('lag', 'LAG')}
                {@render serverTh('cabling', 'Cabling')}
                {@render serverTh('leafSees', 'Leaf sees')}
                {@render serverTh('networks', 'Networks (VLAN)')}
              </tr>
            </thead>
            <tbody>
              {#each shownServer as row (row.id)}
                <tr class:ttable__row--bad={row.rank === 0}>
                  <td>{@render end(row.server, row.serverPort, row.href)}</td>
                  <td>{@render end(row.leaf, row.leafPort, `/devices/${encodeURIComponent(row.leaf)}`)}</td>
                  <td><StatusPill tone={statusTone(row.linkStatus)} label={statusLabel(row.linkStatus)} /></td>
                  <td>
                    {#if row.lag}
                      <StatusPill tone={statusTone(row.lagStatus)} label={`${row.lag} ${row.lagStatus === 'unknown' ? 'no state' : row.lagStatus}`} title="The LAG and its ethernet segment" />
                    {:else}
                      <span class="ttable__none">—</span>
                    {/if}
                  </td>
                  <td>{@render cabling(row.cablingStatus)}</td>
                  <td>{@render sees(row.leafSees)}</td>
                  <td class="ttable__networks">{row.networks || '—'}</td>
                </tr>
              {:else}
                <tr><td class="ttable__empty" colspan="7">No server link matches.</td></tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  {/if}

  {#each graph.warnings as warning (warning)}
    <p class="ttable__note ttable__note--warning">{warning}</p>
  {/each}
  {#if note}
    <p class="ttable__note">{note}</p>
  {/if}
</div>

<style>
  .ttable {
    display: grid;
    gap: 16px;
  }

  .ttable__controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .ttable__search {
    margin-left: auto;
  }

  .ttable__search input {
    width: 300px;
    max-width: 100%;
    padding: 6px 10px;
    border-radius: var(--sw-radius-sm);
    border: 1px solid var(--sw-border-default);
    background: var(--sw-bg-input);
    color: var(--sw-text-primary);
    font-size: 12px;
    outline: none;
    transition: border-color 0.15s, box-shadow 0.15s;
  }

  .ttable__search input::placeholder {
    color: var(--sw-text-muted);
  }

  .ttable__search input:focus {
    border-color: var(--sw-accent);
    box-shadow: 0 0 0 3px var(--sw-accent-glow);
  }

  .ttable__section {
    display: grid;
    gap: 8px;
  }

  .ttable__section h3 {
    font-size: 13px;
    color: var(--sw-text-secondary);
  }

  .ttable__count {
    margin-left: 4px;
    font-weight: 500;
    color: var(--sw-text-muted);
    font-variant-numeric: tabular-nums;
  }

  .ttable__scroll {
    overflow-x: auto;
  }

  .ttable th {
    padding: 0;
  }

  .ttable td {
    padding: 9px 14px;
    white-space: nowrap;
  }

  .ttable__sort {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 10px 14px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-transform: inherit;
    text-align: left;
    cursor: pointer;
  }

  .ttable__sort:hover {
    color: var(--sw-text-secondary);
  }

  .ttable__arrow {
    font-size: 9px;
    opacity: 0.45;
  }

  .ttable__arrow--active {
    color: var(--sw-accent);
    opacity: 1;
  }

  .ttable__row--bad td:first-child {
    box-shadow: inset 3px 0 0 var(--sw-danger);
  }

  .ttable__end {
    color: var(--sw-text-primary);
    font-weight: 600;
    text-decoration: none;
  }

  a.ttable__end:hover {
    color: var(--sw-accent);
  }

  .ttable__port {
    margin-left: 8px;
    font-family: var(--sw-font-mono);
    font-size: 12px;
    color: var(--sw-text-secondary);
  }

  .ttable__sees {
    font-family: var(--sw-font-mono);
    font-size: 12px;
    color: var(--sw-text-secondary);
  }

  .ttable__sees--wrong {
    color: var(--sw-warning);
  }

  .ttable__since {
    margin-left: 6px;
    font-size: 12px;
    color: var(--sw-text-muted);
  }

  .ttable__none {
    color: var(--sw-text-muted);
  }

  .ttable__networks {
    font-family: var(--sw-font-mono);
    font-size: 12px;
    color: var(--sw-text-secondary);
  }

  .ttable__empty {
    color: var(--sw-text-muted);
    text-align: center;
  }

  .ttable__note {
    margin: 0;
    font-size: 12px;
    color: var(--sw-text-muted);
  }

  .ttable__note--warning {
    color: var(--sw-warning);
  }

  @media (max-width: 720px) {
    .ttable__search {
      margin-left: 0;
      width: 100%;
    }

    .ttable__search input {
      width: 100%;
    }
  }

  .ttable__changes {
    font-family: var(--sw-font-mono);
    font-weight: 700;
    color: var(--sw-text-primary);
    margin-right: 6px;
  }

  .ttable__changes--many {
    color: var(--sw-warning);
  }
</style>
