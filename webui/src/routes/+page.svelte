<script lang="ts">
  import { onMount } from 'svelte';

  import { replaceState } from '$app/navigation';
  import { page } from '$app/state';

  import { listServiceModules } from '$lib/core/registry/service-modules';
  import { lowercaseFirst } from '$lib/core/registry/types';
  import { fetchDevices, isPendingQueueItem, type DeviceSummary } from '$lib/core/orchestron/client';
  import { queuesPoll } from '$lib/core/orchestron/poll-store';
  import FabricCheck from '$lib/core/topology/FabricCheck.svelte';
  import FabricEvents from '$lib/core/topology/FabricEvents.svelte';
  import FabricImpact from '$lib/core/topology/FabricImpact.svelte';
  import FabricProblems from '$lib/core/topology/FabricProblems.svelte';
  import TopologyMap from '$lib/core/topology/TopologyMap.svelte';
  import TopologyTable from '$lib/core/topology/TopologyTable.svelte';
  import { buildTopologyGraphs } from '$lib/core/topology/model';
  import { runFabricChecks } from '$lib/core/topology/checks';
  import { fabricImpact } from '$lib/core/topology/impact';
  import { activeProblems, fabricProblems, switchesInMaintenance } from '$lib/core/topology/problems';
  import { restconfGetJson } from '$lib/core/restconf/client';
  import DeviceConfigStatus from '$lib/core/ui/DeviceConfigStatus.svelte';
  import EmptyState from '$lib/core/ui/EmptyState.svelte';
  import SegmentedControl from '$lib/core/ui/SegmentedControl.svelte';
  import Skeleton from '$lib/core/ui/Skeleton.svelte';
  import StatTile from '$lib/core/ui/StatTile.svelte';
  import StatusPill from '$lib/core/ui/StatusPill.svelte';
  import { onGlobalRefresh } from '$lib/core/util/global-refresh';
  import { LatestRequest } from '$lib/core/util/latest-request';
  import { appHref } from '$lib/core/util/nav';
  import { startPolling } from '$lib/core/util/poll';

  import type { FabricCheckReport } from '$lib/core/topology/checks';
  import type { FabricPayload, TopologyGraph, TopologyView } from '$lib/core/topology/model';
  import type { FabricProblem } from '$lib/core/topology/problems';

  const modules = listServiceModules();

  const TOPOLOGY_VIEWS: { value: TopologyView; label: string }[] = [
    { value: 'underlay', label: 'Underlay' },
    { value: 'overlay', label: 'Overlay' },
    { value: 'table', label: 'Table' }
  ];

  function viewFromUrl(value: string | null): TopologyView {
    return TOPOLOGY_VIEWS.find((view) => view.value === value)?.value ?? 'underlay';
  }

  // Kept in the URL (?view=overlay) so that a link opens the same view
  let topologyView = $state<TopologyView>(viewFromUrl(page.url.searchParams.get('view')));

  /** The problem shown on the map; a new object on each click, so that it is brought into sight again. */
  let shownProblem = $state.raw<FabricProblem | null>(null);
  let topologySection: HTMLElement | undefined = $state();

  function showProblem(problem: FabricProblem): void {
    if (topologyView !== problem.view) changeTopologyView(problem.view);
    shownProblem = { ...problem };
    topologySection?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  // The same object until another problem is shown: the map reacts to a new one only, not to each poll
  let shownPin = $derived(
    shownProblem
      ? { fabric: shownProblem.fabric, target: shownProblem.target, label: shownProblem.title, overlayKey: shownProblem.overlayKey }
      : null
  );

  function changeTopologyView(next: TopologyView): void {
    topologyView = next;
    const url = new URL(page.url);
    if (next === 'underlay') {
      url.searchParams.delete('view');
    } else {
      url.searchParams.set('view', next);
    }
    replaceState(url, page.state);
  }

  // Wholesale-replaced on every poll; raw state skips deep proxying.
  let devices = $state.raw<DeviceSummary[]>([]);
  let loadingDevices = $state(true);
  let loadError = $state('');
  let topologyGraphs = $state.raw<TopologyGraph[] | null>(null);
  let loadingTopology = $state(true);
  let topologyError = $state('');
  let topologyNote = $state('');
  let serviceCounts = $state.raw<Record<string, number | null>>({});
  let loadingCounts = $state(true);

  let pendingApprovals = $derived($queuesPoll.queues.filter(isPendingQueueItem).length);
  let queueLoaded = $derived($queuesPoll.loaded);
  let devicesWithoutConfig = $derived(devices.filter((device) => device.hasRunningConfig === false).length);
  let switchesCount = $derived(serviceCounts['ip-fabric-switch'] ?? null);
  let linksCount = $derived(serviceCounts['ip-fabric-link'] ?? null);
  let allLinks = $derived((topologyGraphs ?? []).flatMap((graph) => graph.links));
  let linksUp = $derived(allLinks.filter((link) => link.status === 'up').length);
  // A miscabled link is usually down too; it counts once, as miscabled
  let linksDown = $derived(allLinks.filter((link) => link.status === 'down' && link.cablingStatus !== 'mismatch').length);
  let miscabledFabric = $derived(allLinks.filter((link) => link.cablingStatus === 'mismatch').length);
  let miscabledServer = $derived(
    (topologyGraphs ?? []).flatMap((graph) => graph.servers.flatMap((server) => server.links)).filter((link) => link.cablingStatus === 'mismatch').length
  );
  let miscabled = $derived(miscabledFabric + miscabledServer);
  let allProblems = $derived(fabricProblems(topologyGraphs ?? []));
  // Problems of switches in maintenance are expected: they are listed apart and not counted
  let problems = $derived(activeProblems(allProblems));
  let maintenance = $derived(switchesInMaintenance(topologyGraphs ?? []));
  let impacts = $derived((topologyGraphs ?? []).map((graph) => ({ fabric: graph.fabric, impact: fabricImpact(graph) })));
  let errorCount = $derived(problems.filter((problem) => problem.severity === 'danger').length);
  let liveState = $derived(allLinks.some((link) => link.linkStatus !== 'unknown' || link.bgpStatus !== 'unknown'));

  async function loadDevices(): Promise<void> {
    try {
      loadingDevices = true;
      loadError = '';
      devices = await fetchDevices();
    } catch (error) {
      loadError = error instanceof Error ? error.message : 'Failed to load devices.';
      devices = [];
    } finally {
      loadingDevices = false;
    }
  }

  const topologyRequest = new LatestRequest();

  async function loadTopology(): Promise<void> {
    const isInitialLoad = topologyGraphs === null;
    const token = topologyRequest.begin();
    try {
      if (isInitialLoad) {
        loadingTopology = true;
      }
      topologyNote = '';

      const [fabricResult] = await Promise.allSettled([
        restconfGetJson<FabricPayload>('data/ip-fabric:ip-fabric')
      ]);
      if (!topologyRequest.isCurrent(token)) return;

      if (fabricResult.status !== 'fulfilled') {
        const message = fabricResult.reason instanceof Error
          ? fabricResult.reason.message
          : 'Failed to load the fabric topology.';
        if (isInitialLoad) {
          topologyGraphs = null;
          topologyError = message;
        } else {
          topologyNote = `Refresh failed: ${message}`;
        }
        return;
      }

      topologyError = '';
      topologyGraphs = buildTopologyGraphs(fabricResult.value);
    } finally {
      if (topologyRequest.isCurrent(token)) loadingTopology = false;
    }
  }

  /** One RESTCONF GET per distinct collection root; several modules share `ip-fabric`. */
  async function loadServiceCounts(): Promise<void> {
    const roots = new Map<string, Promise<unknown>>();
    const results = await Promise.all(
      modules.map(async (module) => {
        if (!module.list) return [module.id, null] as const;
        const root = module.collectionRestconfRoot ?? module.restconfRoot;
        let request = roots.get(root);
        if (!request) {
          request = restconfGetJson(root);
          roots.set(root, request);
        }
        try {
          const response = await request;
          return [module.id, module.list(response).length] as const;
        } catch {
          return [module.id, null] as const;
        }
      })
    );
    serviceCounts = Object.fromEntries(results);
    loadingCounts = false;
  }

  /** The last Check fabric, a snapshot that stays until it is run again or closed. */
  let checkReport = $state.raw<FabricCheckReport | null>(null);
  let checking = $state(false);

  /** Reads the devices and the state of the fabric again, then checks them. */
  async function checkFabric(): Promise<void> {
    checking = true;
    try {
      await Promise.all([loadDevices(), loadTopology()]);
      checkReport = runFabricChecks(topologyGraphs ?? [], devices, pendingApprovals);
    } finally {
      checking = false;
    }
  }

  const TOPOLOGY_REFRESH_MS = 2000;

  onMount(() => {
    loadDevices();
    loadTopology();
    loadServiceCounts();

    const offRefresh = onGlobalRefresh(() => {
      loadDevices();
      loadTopology();
      loadServiceCounts();
    });

    const stopTopologyRefresh = startPolling(loadTopology, TOPOLOGY_REFRESH_MS, { immediate: false });

    return () => {
      offRefresh();
      stopTopologyRefresh();
    };
  });
</script>

<div class="overview">
  <div class="page-header page-header--flush">
    <div>
      <h1>Overview</h1>
      <p>Live view of devices, fabric services, and pending changes.</p>
    </div>
  </div>

  <section class="stat-grid" aria-label="Summary" data-tour="stats">
    <StatTile
      label="Devices"
      value={devices.length}
      hint={loadingDevices ? '' : devicesWithoutConfig > 0 ? `${devicesWithoutConfig} without running config` : 'All configured'}
      tone={devicesWithoutConfig > 0 ? 'warning' : 'neutral'}
      href="/devices"
      loading={loadingDevices}
    />
    <StatTile
      label="Pending approvals"
      value={pendingApprovals}
      hint={pendingApprovals > 0 ? 'Waiting for review' : 'Queue is clear'}
      tone={pendingApprovals > 0 ? 'warning' : 'neutral'}
      href="/operations/config-queue"
      loading={!queueLoaded}
    />
    <StatTile
      label="Fabric switches"
      value={switchesCount}
      href="/services/ip-fabric-switch"
      loading={loadingCounts}
    />
    <StatTile
      label="Fabric links"
      value={linksCount}
      hint={linksDown > 0 || miscabledFabric > 0 ? `${linksUp} of ${allLinks.length} up` : linksUp > 0 ? `${linksUp} up` : ''}
      tone={linksDown > 0 || miscabledFabric > 0 ? 'danger' : linksUp > 0 ? 'success' : 'neutral'}
      href="/services/ip-fabric-link"
      loading={loadingCounts}
    />
    <StatTile
      label="Miscabled links"
      value={liveState ? miscabled : null}
      hint={!liveState ? 'No live state' : miscabled === 0 ? 'Cabled as described' : `${miscabledFabric} fabric · ${miscabledServer} server`}
      tone={miscabled > 0 ? 'danger' : 'neutral'}
      loading={loadingTopology}
    />
    <StatTile
      label="Problems"
      value={problems.length}
      hint={(problems.length === 0 ? (liveState ? 'None detected' : 'No live state') : errorCount > 0 ? `${errorCount} error${errorCount === 1 ? '' : 's'}` : 'Warnings only') +
        (maintenance.length > 0 ? ` · ${maintenance.length} drained` : '')}
      tone={errorCount > 0 ? 'danger' : problems.length > 0 ? 'warning' : 'neutral'}
      loading={loadingTopology}
    />
  </section>

  {#if !loadingTopology && !topologyError && topologyGraphs && topologyGraphs.length > 0}
    <section class="overview__section" aria-label="Fabric health">
      <div class="section-head">
        <h2>Fabric Health</h2>
      </div>
      <div class="overview__impacts">
        {#each impacts as entry (entry.fabric)}
          <FabricImpact impact={entry.impact} fabric={impacts.length > 1 ? entry.fabric : ''} />
        {/each}
      </div>
    </section>

    <section class="overview__section" aria-label="Problems">
      <div class="section-head">
        <h2>Problems</h2>
        <button class="btn btn-secondary btn-sm" type="button" disabled={checking} onclick={checkFabric}>
          {checking ? 'Checking…' : 'Check fabric'}
        </button>
      </div>
      {#if checkReport}
        <FabricCheck report={checkReport} running={checking} onrun={checkFabric} onclose={() => (checkReport = null)} />
      {/if}
      <FabricProblems
        problems={allProblems}
        {maintenance}
        {liveState}
        showFabric={topologyGraphs.length > 1}
        shown={shownProblem?.id ?? null}
        onshow={showProblem}
      />
    </section>
  {/if}

  {#if !loadingTopology && !topologyError && topologyGraphs && topologyGraphs.length > 0}
    <section class="overview__section" aria-label="Recent events">
      <div class="section-head">
        <h2>Recent Events</h2>
      </div>
      {#each topologyGraphs as graph (graph.fabric)}
        <FabricEvents events={graph.events} fabric={topologyGraphs.length > 1 ? graph.fabric : ''} />
      {/each}
    </section>
  {/if}

  <section class="overview__section" data-tour="topology" bind:this={topologySection}>
    <div class="section-head">
      <h2>Fabric Topology</h2>
      <SegmentedControl
        ariaLabel="Topology view"
        options={TOPOLOGY_VIEWS}
        value={topologyView}
        onchange={changeTopologyView}
      />
    </div>

    {#if loadingTopology}
      <Skeleton height="320px" />
    {:else if topologyError}
      <EmptyState tone="danger" icon="alert" title="Topology unavailable" description={topologyError} />
    {:else if topologyGraphs && topologyGraphs.length === 0}
      <EmptyState icon="services" title="No fabric yet" description="Create a fabric through RESTCONF or a startup file, then add switches, links and servers." />
    {:else if topologyGraphs}
      {#each topologyGraphs as graph (graph.fabric)}
        {#if topologyView === 'table'}
          <TopologyTable {graph} note={topologyNote} />
        {:else}
          <TopologyMap
            {graph}
            {devices}
            note={topologyNote}
            view={topologyView}
            pin={shownPin?.fabric === graph.fabric ? shownPin : null}
            onclearpin={() => (shownProblem = null)}
          />
        {/if}
      {/each}
    {/if}
  </section>

  <section class="overview__section" data-tour="devices-table">
    <div class="section-head">
      <h2>Devices</h2>
      <a class="btn btn-secondary btn-sm" href={appHref('/devices')}>View all devices</a>
    </div>

    {#if loadingDevices}
      <Skeleton variant="rows" rows={4} />
    {:else if loadError}
      <EmptyState tone="danger" icon="alert" title="Devices unavailable" description={loadError} />
    {:else if devices.length === 0}
      <EmptyState icon="devices" title="No devices" description="No managed devices were returned by the orchestrator." />
    {:else}
      <div class="card device-table">
        <div class="card-body no-pad">
          <table>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Type</th>
                <th scope="col">Address</th>
                <th scope="col">User</th>
                <th scope="col" class="num">Queue</th>
                <th scope="col" class="num">Pending</th>
                <th scope="col">Approval</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {#each devices as device (device.id)}
                <tr>
                  <td><a class="device-table__name" href={appHref(`/devices/${encodeURIComponent(device.id)}`)}>{device.name}</a></td>
                  <td>{device.type ?? '—'}</td>
                  <td class="monospace">{device.address ?? '—'}</td>
                  <td>{device.username ?? '—'}</td>
                  <td class="num">{device.queueLength ?? 0}</td>
                  <td class="num" class:device-table__attention={(device.pendingApprovals ?? 0) > 0}>{device.pendingApprovals ?? 0}</td>
                  <td>
                    {#if device.approvalRequired}
                      <StatusPill tone="warning" label="Required" />
                    {:else}
                      <StatusPill tone="neutral" label="Auto" dot={false} />
                    {/if}
                  </td>
                  <td>
                    <DeviceConfigStatus hasRunningConfig={device.hasRunningConfig} />
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>
    {/if}
  </section>

  <section class="overview__section" data-tour="service-cards">
    <div class="section-head">
      <h2>Services</h2>
      <a class="btn btn-secondary btn-sm" href={appHref('/services')}>View all services</a>
    </div>

    <div class="service-grid">
      {#each modules as module (module.id)}
        <article class="service-card card">
          <div class="card-header">
            <h3>{module.title}</h3>
          </div>

          <div class="card-body">
            <div class="service-card__count">
              {#if loadingCounts}
                <Skeleton variant="text" width="64px" />
              {:else}
                <strong>{serviceCounts[module.id] ?? '—'}</strong>
                <span>{module.collectionLabel.toLowerCase()} configured</span>
              {/if}
            </div>

            <div class="service-card__actions">
              <a class="btn btn-primary btn-sm" href={appHref(`/services/${module.id}/new`)}>Create new</a>
              <a class="btn btn-secondary btn-sm" href={appHref(`/services/${module.id}`)}>View {lowercaseFirst(module.collectionLabel)}</a>
            </div>
          </div>
        </article>
      {/each}
    </div>
  </section>
</div>

<style>
  .overview {
    display: grid;
    gap: 24px;
  }

  /* Six tiles: one row, or two even rows of three, or three of two */
  .stat-grid {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }

  @media (max-width: 1280px) {
    .stat-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 640px) {
    .stat-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .overview__section {
    display: grid;
    gap: 14px;
  }

  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  .section-head h2 {
    font-size: 16px;
  }

  .device-table {
    overflow: hidden;
  }

  .device-table__name {
    color: var(--sw-text-primary);
    font-weight: 600;
    text-decoration: none;
  }

  .device-table__name:hover {
    color: var(--sw-accent);
  }

  .device-table__attention {
    color: var(--sw-warning);
    font-weight: 600;
  }

  .service-card__count {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 16px;
    min-height: 30px;
  }

  .service-card__count strong {
    font-size: 24px;
    font-weight: 600;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
  }

  .service-card__count span {
    font-size: 13px;
    color: var(--sw-text-secondary);
  }

  @media (max-width: 720px) {
    .section-head {
      flex-direction: column;
      align-items: stretch;
    }

    .device-table .card-body {
      overflow-x: auto;
    }
  }

  .overview__impacts {
    display: grid;
    gap: 12px;
  }
</style>
