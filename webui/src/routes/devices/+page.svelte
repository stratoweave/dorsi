<script lang="ts">
  import { onMount, untrack } from 'svelte';

  import { deviceRows, ROLE_LABEL, type DeviceRow } from '$lib/core/devices/inventory';
  import { listView } from '$lib/core/list-view.svelte';
  import { fetchDevices, type DeviceSummary } from '$lib/core/orchestron/client';
  import { restconfGetJson } from '$lib/core/restconf/client';
  import { buildTopologyGraphs, type FabricPayload, type SwitchRole, type TopologyGraph } from '$lib/core/topology/model';
  import { matchesQuery } from '$lib/core/topology/table';
  import EmptyState from '$lib/core/ui/EmptyState.svelte';
  import Skeleton from '$lib/core/ui/Skeleton.svelte';
  import SortButton from '$lib/core/ui/SortButton.svelte';
  import StateDot from '$lib/core/ui/StateDot.svelte';
  import { onGlobalRefresh } from '$lib/core/util/global-refresh';
  import { LatestRequest } from '$lib/core/util/latest-request';
  import { appHref } from '$lib/core/util/nav';
  import { startPolling } from '$lib/core/util/poll';

  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  type SortKey = 'name' | 'role' | 'vendor' | 'version' | 'address' | 'state';

  const view = listView({ q: '', role: '', vendor: '', state: '', sort: 'role', order: 'asc' });

  // The first list comes with the page; the polls replace it.
  let devices = $state.raw<DeviceSummary[]>(untrack(() => data.devices));
  let error = $state(untrack(() => data.loadError));
  let graphs = $state.raw<TopologyGraph[] | null>(null);
  let fabricNote = $state('');

  let rows = $derived(deviceRows(devices, graphs));
  let vendors = $derived([...new Set(rows.map((row) => row.vendor).filter(Boolean))].sort());
  let roles = $derived((['super-spine', 'spine', 'leaf'] as SwitchRole[]).filter((role) => rows.some((row) => row.role === role)));
  let fabrics = $derived(new Set(rows.map((row) => row.fabric).filter(Boolean)));

  let shown = $derived(sortRows(rows.filter(matches), view.sort as SortKey, view.order === 'desc'));
  let filtered = $derived(view.q !== '' || view.role !== '' || view.vendor !== '' || view.state !== '');
  let attention = $derived(rows.filter((row) => row.rank < 2).length);

  function matches(row: DeviceRow): boolean {
    if (view.role && row.role !== view.role) return false;
    if (view.vendor && row.vendor !== view.vendor) return false;
    if (view.state === 'attention' && row.rank === 2) return false;
    if (view.state === 'ok' && row.rank !== 2) return false;
    return matchesQuery([row.name, row.address, row.vendor, row.version, row.fabric], view.q);
  }

  const collator = new Intl.Collator(undefined, { numeric: true });

  const SORT_VALUE: Record<SortKey, (row: DeviceRow) => string | number> = {
    name: (row) => row.name,
    role: (row) => row.roleRank,
    vendor: (row) => row.vendor,
    version: (row) => row.version,
    address: (row) => row.address,
    state: (row) => row.rank
  };

  /** Ties go by role, from the top of the fabric down, then by name. */
  function sortRows(list: DeviceRow[], key: SortKey, descending: boolean): DeviceRow[] {
    const value = SORT_VALUE[key] ?? SORT_VALUE.role;
    const byPlace = (a: DeviceRow, b: DeviceRow) => a.roleRank - b.roleRank || collator.compare(a.name, b.name);
    return [...list].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      const order = typeof va === 'number' && typeof vb === 'number' ? va - vb : collator.compare(String(va), String(vb));
      return (descending ? -order : order) || byPlace(a, b);
    });
  }

  function order(key: SortKey): 'ascending' | 'descending' | 'none' {
    if (view.sort !== key) return 'none';
    return view.order === 'desc' ? 'descending' : 'ascending';
  }

  function sortBy(key: SortKey): void {
    if (view.sort === key) {
      view.order = view.order === 'desc' ? 'asc' : 'desc';
    } else {
      view.sort = key;
      view.order = 'asc';
    }
  }

  function clearFilters(): void {
    view.q = '';
    view.role = '';
    view.vendor = '';
    view.state = '';
  }

  const devicesRequest = new LatestRequest();
  const fabricRequest = new LatestRequest();

  async function loadDevices(): Promise<void> {
    const token = devicesRequest.begin();
    try {
      const next = await fetchDevices();
      if (!devicesRequest.isCurrent(token)) return;
      devices = next;
      error = '';
    } catch (loadError) {
      if (!devicesRequest.isCurrent(token)) return;
      // Keep the last list on a failed poll; say so only when there is none.
      if (devices.length === 0) error = loadError instanceof Error ? loadError.message : 'Failed to load devices.';
    }
  }

  async function loadFabric(): Promise<void> {
    const token = fabricRequest.begin();
    try {
      const payload = await restconfGetJson<FabricPayload>('data/ip-fabric:ip-fabric');
      if (!fabricRequest.isCurrent(token)) return;
      graphs = buildTopologyGraphs(payload);
      fabricNote = '';
    } catch (loadError) {
      if (!fabricRequest.isCurrent(token)) return;
      fabricNote = `The fabric could not be read, so roles and problems are missing: ${loadError instanceof Error ? loadError.message : loadError}`;
    }
  }

  const REFRESH_MS = 5000;

  onMount(() => {
    const load = () => Promise.all([loadDevices(), loadFabric()]);
    const stop = startPolling(load, REFRESH_MS, { immediate: false });
    void loadFabric();
    const off = onGlobalRefresh(load);
    return () => {
      stop();
      off();
    };
  });
</script>

{#snippet head(label: string, key: SortKey)}
  <th scope="col" aria-sort={order(key)}>
    <SortButton {label} order={order(key)} onclick={() => sortBy(key)} />
  </th>
{/snippet}

<div class="page-header">
  <div>
    <h1>Devices</h1>
    {#if rows.length > 0}
      <p>
        {rows.length} switch{rows.length === 1 ? '' : 'es'}{#if vendors.length > 1}&nbsp;from {vendors.length} vendors{/if}{#if fabrics.size > 1}&nbsp;in {fabrics.size} fabrics{/if}{#if graphs}{#if attention > 0}&nbsp;· <button class="link" type="button" onclick={() => (view.state = 'attention')}>{attention} need{attention === 1 ? 's' : ''} attention</button>{:else}&nbsp;· all OK{/if}{/if}
      </p>
    {/if}
  </div>
</div>

{#if error}
  <EmptyState tone="danger" icon="alert" title="Devices unavailable" description={error} />
{:else if devices.length === 0}
  <p class="text-muted">StratoWeave has no devices.</p>
{:else}
  <section class="card devices" data-tour="device-table">
    <div class="devices__filters">
      <label class="devices__search">
        <span class="sr-only">Search devices</span>
        <input type="search" bind:value={view.q} placeholder="Name, address, vendor or version" />
      </label>
      {#if roles.length > 1}
        <label>
          <span class="sr-only">Role</span>
          <select bind:value={view.role}>
            <option value="">all roles</option>
            {#each roles as role (role)}
              <option value={role}>{ROLE_LABEL[role].toLowerCase()}</option>
            {/each}
          </select>
        </label>
      {/if}
      {#if vendors.length > 1}
        <label>
          <span class="sr-only">Vendor</span>
          <select bind:value={view.vendor}>
            <option value="">all vendors</option>
            {#each vendors as vendor (vendor)}
              <option value={vendor}>{vendor}</option>
            {/each}
          </select>
        </label>
      {/if}
      <label>
        <span class="sr-only">State</span>
        <select bind:value={view.state}>
          <option value="">any state</option>
          <option value="attention">needs attention</option>
          <option value="ok">OK</option>
        </select>
      </label>
      <span class="devices__count">{shown.length} of {rows.length}</span>
    </div>

    <div class="devices__scroll">
      <table>
        <thead>
          <tr>
            {@render head('Device', 'name')}
            {@render head('Role', 'role')}
            {@render head('Vendor', 'vendor')}
            {@render head('Version', 'version')}
            {@render head('Address', 'address')}
            {@render head('State', 'state')}
          </tr>
        </thead>
        <tbody>
          {#each shown as row (row.id)}
            <tr>
              <td><a class="devices__name" href={appHref(`/devices/${encodeURIComponent(row.id)}`)}>{row.name}</a></td>
              <td>
                {#if row.role}
                  {ROLE_LABEL[row.role]}{#if row.switchId !== null}<span class="devices__id">&nbsp;· id {row.switchId}</span>{/if}
                {:else if graphs}
                  <span class="text-muted">not in a fabric</span>
                {/if}
              </td>
              <td>{row.vendor || '—'}</td>
              <td class="monospace">{row.version || '—'}</td>
              <td class="monospace">{row.address || '—'}</td>
              <td>
                {#if graphs || row.state.tone !== 'success'}
                  <StateDot tone={row.state.tone} text={row.state.text} title={row.state.detail} />
                {:else}
                  <Skeleton variant="text" width="3rem" />
                {/if}
              </td>
            </tr>
          {:else}
            <tr>
              <td class="devices__empty" colspan="6">
                No device matches. <button class="link" type="button" onclick={clearFilters}>Show all</button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
  {#if fabricNote}
    <p class="devices__note">{fabricNote}</p>
  {/if}
  {#if filtered && shown.length > 0}
    <p class="devices__note"><button class="link" type="button" onclick={clearFilters}>Show all {rows.length}</button></p>
  {/if}
{/if}

<style>
  .devices__filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 12px 16px;
    border-bottom: 1px solid var(--sw-border-subtle);
  }

  .devices__search {
    flex: 0 1 20rem;
  }

  .devices__filters input,
  .devices__filters select {
    width: 100%;
    padding: 6px 10px;
    font-size: 13px;
    color: var(--sw-text-primary);
    background: var(--sw-bg-input);
    border: 1px solid var(--sw-border-default);
    border-radius: var(--sw-radius-sm);
  }

  .devices__filters input::placeholder {
    color: var(--sw-text-muted);
  }

  .devices__filters input:focus-visible,
  .devices__filters select:focus-visible {
    outline: 2px solid var(--sw-accent);
    outline-offset: 1px;
  }

  .devices__count {
    margin-left: auto;
    font-size: 12px;
    color: var(--sw-text-muted);
    white-space: nowrap;
  }

  .devices__scroll {
    overflow-x: auto;
  }

  /* Sentence case and closer rows than the global tables. */
  .devices th {
    text-transform: none;
    letter-spacing: 0;
    font-size: 12px;
    font-weight: 500;
  }

  .devices td {
    padding-top: 9px;
    padding-bottom: 9px;
    white-space: nowrap;
  }

  .devices__name {
    font-weight: 600;
    color: var(--sw-text-primary);
    text-decoration: none;
  }

  .devices__name:hover {
    color: var(--sw-accent);
    text-decoration: underline;
  }

  .devices__id {
    color: var(--sw-text-muted);
  }

  .devices__empty {
    padding: 20px 16px;
    color: var(--sw-text-muted);
    text-align: center;
  }

  .devices__note {
    margin: 10px 2px 0;
    font-size: 12px;
    color: var(--sw-text-muted);
  }

  .link {
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    color: var(--sw-accent);
    cursor: pointer;
  }

  .link:hover {
    text-decoration: underline;
  }

  @media (max-width: 720px) {
    .devices__search {
      flex-basis: 100%;
    }

    .devices__count {
      margin-left: 0;
    }
  }
</style>
