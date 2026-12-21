<script lang="ts">
  import { invalidate } from '$app/navigation';
  import { onMount } from 'svelte';

  import { deviceRows, portRows, ROLE_LABEL, summaryOf, type LinkTone, type PortRow } from '$lib/core/devices/inventory';
  import {
    approvalStatus,
    approveConfigQueueItem,
    fetchConfigQueueItem,
    fetchDeviceConfigQueue,
    resyncDevice,
    type QueueItemDetail
  } from '$lib/core/orchestron/client';
  import { restconfGetJson } from '$lib/core/restconf/client';
  import { buildTopologyGraphs, type FabricPayload, type TopologyGraph } from '$lib/core/topology/model';
  import XmlDiff from '$lib/core/diff/XmlDiff.svelte';
  import EmptyState from '$lib/core/ui/EmptyState.svelte';
  import NavIcon from '$lib/core/ui/NavIcon.svelte';
  import StateDot from '$lib/core/ui/StateDot.svelte';
  import StatusBanner from '$lib/core/ui/StatusBanner.svelte';
  import StatusPill from '$lib/core/ui/StatusPill.svelte';
  import { onGlobalRefresh } from '$lib/core/util/global-refresh';
  import { LatestRequest } from '$lib/core/util/latest-request';
  import { appHref } from '$lib/core/util/nav';
  import { startPolling } from '$lib/core/util/poll';

  import type { StatusMessage } from '$lib/core/ui/status-flash.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // The layout remounts this page per pathname, so one load per device suffices.
  let configQueue = $state.raw<Record<string, { tid?: string }>>({});
  let selectedQueueItem: string | null = $state(null);
  let queueItemDetail = $state.raw<QueueItemDetail | null>(null);
  let resyncing = $state(false);
  let message = $state<StatusMessage | null>(null);
  let loadingQueue = $state(true);
  let approvingItem: string | null = $state(null);
  let graphs = $state.raw<TopologyGraph[] | null>(null);
  let moduleQuery = $state('');

  let device = $derived(data.device);
  let deviceId = $derived(data.deviceId);
  let error = $derived(data.loadError);
  let queueEntries = $derived(Object.entries(configQueue));

  // The switch in its fabric: role, state and problems, as the Devices list has them
  let row = $derived(device ? deviceRows([summaryOf(device)], graphs)[0] : null);
  let graph = $derived(graphs?.find((entry) => entry.switches.some((node) => node.name === device?.name)) ?? null);
  let ports = $derived(graph && device ? portRows(graph, device.name) : []);
  let modules = $derived(
    (device?.modules ?? []).filter((info) =>
      !moduleQuery.trim() || `${info.name} ${info.namespace}`.toLowerCase().includes(moduleQuery.trim().toLowerCase())
    )
  );
  let flags = $derived(Object.entries(device?.featureFlags ?? {}));

  const LINK_TONE: Record<LinkTone, 'success' | 'danger' | 'muted'> = { up: 'success', down: 'danger', unknown: 'muted' };
  const LINK_TEXT: Record<LinkTone, string> = { up: 'up', down: 'down', unknown: 'no state' };

  function cabling(port: PortRow): { tone: 'success' | 'danger' | 'muted'; text: string; title: string } {
    if (!port.sees) return { tone: 'muted', text: 'no LLDP', title: 'The port sees no neighbor over LLDP.' };
    if (port.sees.expected) return { tone: 'success', text: 'ok', title: `Sees ${port.sees.text}` };
    return { tone: 'danger', text: 'wrong', title: `Sees ${port.sees.text}, not ${port.peer} ${port.peerPort}` };
  }

  const fabricRequest = new LatestRequest();

  async function loadFabric(): Promise<void> {
    const token = fabricRequest.begin();
    try {
      const payload = await restconfGetJson<FabricPayload>('data/ip-fabric:ip-fabric');
      if (fabricRequest.isCurrent(token)) graphs = buildTopologyGraphs(payload);
    } catch {
      // The page still has the device; the fabric comes with the next poll.
    }
  }

  const FABRIC_REFRESH_MS = 5000;
  const DEVICE_REFRESH_MS = 10000;

  onMount(() => {
    void loadConfigQueue();
    void loadFabric();
    const stopFabric = startPolling(loadFabric, FABRIC_REFRESH_MS, { immediate: false });
    const stopDevice = startPolling(
      () => Promise.all([invalidate(`data:device:${data.deviceId}`), loadConfigQueue()]),
      DEVICE_REFRESH_MS,
      { immediate: false }
    );
    const off = onGlobalRefresh(() => {
      invalidate(`data:device:${data.deviceId}`);
      void loadConfigQueue();
      void loadFabric();
    });
    return () => {
      stopFabric();
      stopDevice();
      off();
    };
  });

  async function loadConfigQueue(): Promise<void> {
    try {
      configQueue = await fetchDeviceConfigQueue(deviceId);

      if (selectedQueueItem && !configQueue[selectedQueueItem]) {
        selectedQueueItem = null;
        queueItemDetail = null;
      }
    } catch (loadError) {
      console.error('Failed to load config queue:', loadError);
      configQueue = {};
    } finally {
      loadingQueue = false;
    }
  }

  async function viewQueueItem(queueId: string): Promise<void> {
    try {
      selectedQueueItem = queueId;
      queueItemDetail = await fetchConfigQueueItem(deviceId, queueId);
    } catch (loadError) {
      message = {
        type: 'error',
        text: loadError instanceof Error ? loadError.message : 'Failed to load queue item.'
      };
    }
  }

  async function handleApproveItem(queueId: string): Promise<void> {
    try {
      approvingItem = queueId;
      const detail =
        selectedQueueItem === queueId && queueItemDetail
          ? queueItemDetail
          : await fetchConfigQueueItem(deviceId, queueId);

      await approveConfigQueueItem(deviceId, queueId, detail.device_txid, true);
      message = { type: 'success', text: `Queue item ${queueId} approved and pushed to device.` };

      if (selectedQueueItem === queueId) {
        selectedQueueItem = null;
        queueItemDetail = null;
      }

      await loadConfigQueue();
    } catch (approveError) {
      message = {
        type: 'error',
        text: approveError instanceof Error ? approveError.message : 'Failed to approve queue item.'
      };
    } finally {
      approvingItem = null;
    }
  }

  async function handleResync(): Promise<void> {
    try {
      resyncing = true;
      message = null;
      await resyncDevice(deviceId);
      message = { type: 'success', text: 'Device resynced successfully.' };
      await invalidate(`data:device:${data.deviceId}`);
      await loadConfigQueue();
    } catch (resyncError) {
      message = {
        type: 'error',
        text: resyncError instanceof Error ? resyncError.message : 'Failed to resync device.'
      };
    } finally {
      resyncing = false;
    }
  }
</script>

{#snippet linkState(tone: LinkTone)}
  <StateDot tone={LINK_TONE[tone]} text={LINK_TEXT[tone]} />
{/snippet}

<div class="device-detail">
  {#if error}
    <div class="page-header page-header--flush">
      <div>
        <h1>Device</h1>
      </div>
    </div>
    <EmptyState tone="danger" icon="alert" title="Device unavailable" description={error} />
  {:else if device && row}
    <div class="page-header page-header--flush">
      <div class="device-detail__title" data-tour="device-head">
        <h1>{device.name || device.id}</h1>
        <p class="device-detail__facts">
          <StateDot tone={row.state.tone} text={row.state.text} title={row.state.detail} />
          {#if row.role}
            <span>{ROLE_LABEL[row.role]}{#if row.switchId !== null}, id {row.switchId}{/if}{#if graphs && graphs.length > 1}&nbsp;in {row.fabric}{/if}</span>
          {/if}
          {#if row.vendor}
            <span title={device.type}>{row.vendor} <span class="monospace">{row.version}</span></span>
          {/if}
          {#each device.addresses as address (address.name)}
            <span class="monospace" title={`${address.name} address`}>{address.address}{address.port ? `:${address.port}` : ''}</span>
          {/each}
          {#if device.username}
            <span>user <span class="monospace">{device.username}</span></span>
          {/if}
          <span>{device.approvalRequired ? 'changes wait for approval' : 'changes go out without approval'}</span>
        </p>
      </div>

      <div class="device-detail__actions" data-tour="device-actions">
        <a class="btn btn-secondary" href={appHref(`/devices/${encodeURIComponent(deviceId)}/config`)}>
          <NavIcon name="file" size={15} /> Configuration
        </a>
        <a class="btn btn-secondary" href={appHref(`/devices/${encodeURIComponent(deviceId)}/log`)}>
          <NavIcon name="history" size={15} /> Log
        </a>
        <button class="btn btn-secondary" type="button" disabled={resyncing} onclick={handleResync}>
          <NavIcon name="refresh" size={15} /> {resyncing ? 'Resyncing...' : 'Resync'}
        </button>
      </div>
    </div>

    <StatusBanner {message} />

    {#if row.problems.length > 0}
      <section class="card">
        <div class="card-header">
          <h2>Problems</h2>
        </div>
        <ul class="problems">
          {#each row.problems as problem (problem.id)}
            <li>
              <StateDot tone={problem.severity} text={problem.title} />
              {#each problem.detail as line, index (index)}
                <p class="problems__detail">{line}</p>
              {/each}
              {#if problem.hint}
                <p class="problems__hint">{problem.hint}</p>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if ports.length > 0}
      <section class="card ports">
        <div class="card-header">
          <h2>Ports</h2>
          <span class="card-header__note push-right">{ports.length} in the fabric</span>
        </div>
        <div class="card-body no-pad ports__scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Port</th>
                <th scope="col">Connected to</th>
                <th scope="col">Link</th>
                <th scope="col">eBGP or LAG</th>
                <th scope="col">Cabling</th>
              </tr>
            </thead>
            <tbody>
              {#each ports as port (port.id)}
                {@const seen = cabling(port)}
                <tr>
                  <td class="monospace">{port.port}</td>
                  <td>
                    <a class="ports__peer" href={appHref(port.peerHref)}>{port.peer}</a>
                    <span class="monospace ports__peer-port">{port.peerPort}</span>
                  </td>
                  <td>{@render linkState(port.link)}</td>
                  <td>
                    {#if port.session}
                      <span class="ports__session">{port.session.label}</span>
                      {@render linkState(port.session.status)}
                    {:else}
                      <span class="text-muted">—</span>
                    {/if}
                  </td>
                  <td><StateDot tone={seen.tone} text={seen.text} title={seen.title} /></td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </section>
    {/if}

    <section class="card" data-tour="device-queue">
      <div class="card-header">
        <h2>Configuration queue</h2>
        <span class="card-header__note push-right">
          {#if !loadingQueue}
            {queueEntries.length === 0 ? 'empty' : `${queueEntries.length} waiting`}{#if (device.pendingApprovals ?? 0) > 0}, {device.pendingApprovals} to approve{/if}
          {/if}
        </span>
      </div>

      {#if !loadingQueue && queueEntries.length > 0}
        <div class="card-body">
          <div class="queue-layout">
            <div class="queue-layout__list">
              {#each queueEntries as [queueId, item], index (queueId)}
                <div class:selected={selectedQueueItem === queueId} class="queue-card">
                  <div class="queue-card__header">
                    <strong class="monospace">{queueId}</strong>
                    {#if item.tid && item.tid !== queueId}
                      <StatusPill tone="neutral" label={item.tid} mono dot={false} title="Transaction ID" />
                    {/if}
                  </div>
                  <div class="queue-card__actions">
                    <button class="btn btn-secondary btn-sm" type="button" onclick={() => viewQueueItem(queueId)}>
                      View diff
                    </button>
                    <button
                      class="btn btn-primary btn-sm"
                      type="button"
                      disabled={index !== 0 || approvingItem === queueId}
                      title={index !== 0 ? 'Only the first queued change per device can be approved.' : undefined}
                      onclick={() => handleApproveItem(queueId)}
                    >
                      {approvingItem === queueId ? 'Approving...' : 'Approve'}
                    </button>
                  </div>
                </div>
              {/each}
            </div>

            <div class="queue-layout__detail">
              {#if selectedQueueItem && queueItemDetail}
                {@const status = approvalStatus(queueItemDetail.approved)}
                <div class="queue-layout__detail-header">
                  <h3 class="monospace">{selectedQueueItem}</h3>
                  <StatusPill tone={status.tone} label={status.label} />
                </div>
                {#if queueItemDetail.config_diff}
                  <XmlDiff diff={queueItemDetail.config_diff} minHeight="16rem" maxHeight="var(--sw-code-viewer-height)" />
                {:else}
                  <p class="text-muted">This change carries no diff.</p>
                {/if}
              {:else}
                <p class="text-muted">View the diff of a change to see it here.</p>
              {/if}
            </div>
          </div>
        </div>
      {/if}
    </section>

    <details class="card modules" data-tour="device-modules">
      <summary class="card-header">
        <h2>YANG modules</h2>
        <span class="card-header__note push-right">{device.modules?.length ?? 0}</span>
      </summary>

      {#if device.modules?.length}
        <div class="modules__filter">
          <label>
            <span class="sr-only">Filter the modules</span>
            <input type="search" bind:value={moduleQuery} placeholder="Module or namespace" />
          </label>
          {#if flags.length > 0}
            <span class="modules__flags">
              Feature flags:
              {#each flags as [flag, enabled], index (flag)}
                {index > 0 ? ', ' : ''}<span class="monospace">{flag}</span> {enabled ? 'on' : 'off'}
              {/each}
            </span>
          {/if}
        </div>
        <div class="card-body no-pad module-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Module</th>
                <th scope="col">Namespace</th>
                <th scope="col">Revision</th>
                <th scope="col" class="num">Features</th>
              </tr>
            </thead>
            <tbody>
              {#each modules as moduleInfo (`${moduleInfo.name}@${moduleInfo.revision ?? ''}`)}
                <tr>
                  <td class="monospace">{moduleInfo.name}</td>
                  <td class="module-table__ns" title={moduleInfo.namespace}>{moduleInfo.namespace}</td>
                  <td class="monospace">{moduleInfo.revision || '—'}</td>
                  <td class="num">{moduleInfo.features?.length ?? 0}</td>
                </tr>
              {:else}
                <tr><td class="text-muted" colspan="4">No module matches.</td></tr>
              {/each}
            </tbody>
          </table>
        </div>
      {:else}
        <div class="card-body">
          <p class="text-muted">The device reported no modules.</p>
        </div>
      {/if}
    </details>
  {/if}
</div>

<style>
  .device-detail {
    display: grid;
    gap: 20px;
  }

  .device-detail :global(.page-header) {
    align-items: center;
  }

  .device-detail__title {
    display: grid;
    gap: 8px;
  }

  .device-detail__facts {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 0;
    margin: 0;
    font-size: 13px;
    color: var(--sw-text-secondary);
  }

  /* A middle dot between the facts, as fleetmgr has them. */
  .device-detail__facts > :global(* + *)::before {
    content: '·';
    margin: 0 8px;
    color: var(--sw-text-muted);
  }

  .device-detail__actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .device-detail :global(.card-header h2) {
    font-size: 14px;
  }

  .device-detail :global(th) {
    text-transform: none;
    letter-spacing: 0;
    font-size: 12px;
    font-weight: 500;
  }

  .card-header__note {
    font-size: 12px;
    color: var(--sw-text-muted);
  }

  .problems {
    display: grid;
    gap: 14px;
    margin: 0;
    padding: 14px 20px 16px;
    list-style: none;
  }

  .problems li {
    display: grid;
    gap: 4px;
  }

  .problems__detail,
  .problems__hint {
    margin: 0 0 0 14px;
    font-size: 12px;
    color: var(--sw-text-secondary);
  }

  .problems__hint {
    color: var(--sw-text-muted);
  }

  .ports__scroll {
    overflow-x: auto;
  }

  .ports td {
    padding-top: 9px;
    padding-bottom: 9px;
    white-space: nowrap;
  }

  .ports__peer {
    color: var(--sw-text-primary);
    font-weight: 500;
    text-decoration: none;
  }

  .ports__peer:hover {
    color: var(--sw-accent);
    text-decoration: underline;
  }

  .ports__peer-port {
    margin-left: 6px;
    color: var(--sw-text-secondary);
  }

  .ports__session {
    display: inline-block;
    min-width: 3.5em;
    color: var(--sw-text-secondary);
  }

  .queue-layout__detail-header h3 {
    font-size: 13px;
  }

  .queue-layout {
    display: grid;
    gap: 16px;
    grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.4fr);
  }

  .queue-layout__list {
    display: grid;
    gap: 10px;
    align-content: start;
  }

  .queue-card {
    display: grid;
    gap: 10px;
    padding: 12px 14px;
    border: 1px solid var(--sw-border-subtle);
    border-radius: var(--sw-radius-md);
    background: var(--sw-bg-elevated);
    transition: border-color var(--sw-dur-fast), background var(--sw-dur-fast);
  }

  .queue-card.selected {
    border-color: var(--sw-accent-dim);
  }

  .queue-card__header,
  .queue-card__actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .queue-card__header strong {
    font-size: 13px;
  }

  .queue-card__actions {
    flex-wrap: wrap;
  }

  .queue-layout__detail {
    display: grid;
    gap: 12px;
    align-content: start;
    min-width: 0;
  }

  .queue-layout__detail p {
    margin: 0;
    font-size: 13px;
  }

  .queue-layout__detail-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .modules summary {
    cursor: pointer;
    list-style: none;
  }

  .modules summary::-webkit-details-marker {
    display: none;
  }

  .modules summary h2::before {
    content: '▸';
    display: inline-block;
    width: 1em;
    color: var(--sw-text-muted);
    transition: transform var(--sw-dur-fast);
  }

  .modules[open] summary h2::before {
    transform: rotate(90deg);
  }

  .modules:not([open]) summary {
    border-bottom: none;
  }

  .modules__filter {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    padding: 12px 16px;
    border-bottom: 1px solid var(--sw-border-subtle);
  }

  .modules__filter input {
    width: 18rem;
    max-width: 100%;
    padding: 6px 10px;
    font-size: 13px;
    color: var(--sw-text-primary);
    background: var(--sw-bg-input);
    border: 1px solid var(--sw-border-default);
    border-radius: var(--sw-radius-sm);
  }

  .modules__flags {
    font-size: 12px;
    color: var(--sw-text-muted);
  }

  .module-table-wrap {
    overflow: auto;
    max-height: 32rem;
  }

  .module-table__ns {
    max-width: 420px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--sw-text-secondary);
  }

  @media (max-width: 960px) {
    .queue-layout {
      grid-template-columns: 1fr;
    }
  }
</style>
