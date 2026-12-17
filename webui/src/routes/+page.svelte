<script lang="ts">
  import { onMount } from 'svelte';

  import { replaceState } from '$app/navigation';
  import { page } from '$app/state';

  import { fetchDevices, isPendingQueueItem, type DeviceSummary } from '$lib/core/orchestron/client';
  import { queuesPoll } from '$lib/core/orchestron/poll-store';
  import FabricCheck from '$lib/core/topology/FabricCheck.svelte';
  import FabricEvents from '$lib/core/topology/FabricEvents.svelte';
  import FabricHealthBar from '$lib/core/topology/FabricHealthBar.svelte';
  import FabricImpact from '$lib/core/topology/FabricImpact.svelte';
  import FabricProblems from '$lib/core/topology/FabricProblems.svelte';
  import TopologyMap from '$lib/core/topology/TopologyMap.svelte';
  import TopologyTable from '$lib/core/topology/TopologyTable.svelte';
  import { buildTopologyGraphs } from '$lib/core/topology/model';
  import { runFabricChecks } from '$lib/core/topology/checks';
  import { fabricImpact } from '$lib/core/topology/impact';
  import { activeProblems, fabricProblems, switchesInMaintenance } from '$lib/core/topology/problems';
  import { restconfGetJson } from '$lib/core/restconf/client';
  import Dialog from '$lib/core/ui/Dialog.svelte';
  import EmptyState from '$lib/core/ui/EmptyState.svelte';
  import NavIcon from '$lib/core/ui/NavIcon.svelte';
  import SegmentedControl from '$lib/core/ui/SegmentedControl.svelte';
  import Skeleton from '$lib/core/ui/Skeleton.svelte';
  import { onGlobalRefresh } from '$lib/core/util/global-refresh';
  import { LatestRequest } from '$lib/core/util/latest-request';
  import { startPolling } from '$lib/core/util/poll';

  import type { FabricCheckReport } from '$lib/core/topology/checks';
  import type { FabricPayload, TopologyGraph, TopologyView } from '$lib/core/topology/model';
  import type { FabricProblem } from '$lib/core/topology/problems';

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
    dialog = null;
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

  /** The dialog that is open: the overview itself shows only the topology and a line of health. */
  let dialog = $state<'problems' | 'events' | 'check' | null>(null);

  let pendingApprovals = $derived($queuesPoll.queues.filter(isPendingQueueItem).length);
  let allLinks = $derived((topologyGraphs ?? []).flatMap((graph) => graph.links));
  let allProblems = $derived(fabricProblems(topologyGraphs ?? []));
  // Problems of switches in maintenance are expected: they are listed apart and not counted
  let problems = $derived(activeProblems(allProblems));
  let maintenance = $derived(switchesInMaintenance(topologyGraphs ?? []));
  let impacts = $derived((topologyGraphs ?? []).map((graph) => ({ fabric: graph.fabric, impact: fabricImpact(graph) })));
  let errorCount = $derived(problems.filter((problem) => problem.severity === 'danger').length);
  let eventCount = $derived((topologyGraphs ?? []).reduce((sum, graph) => sum + graph.events.length, 0));
  let haveFabric = $derived(!loadingTopology && !topologyError && (topologyGraphs?.length ?? 0) > 0);
  let multiFabric = $derived((topologyGraphs?.length ?? 0) > 1);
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

  /** The last Check fabric, a snapshot that stays until it is run again or closed. */
  let checkReport = $state.raw<FabricCheckReport | null>(null);
  let checking = $state(false);

  /** Reads the devices and the state of the fabric again, then checks them. */
  async function checkFabric(): Promise<void> {
    dialog = 'check';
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

    const offRefresh = onGlobalRefresh(() => {
      loadDevices();
      loadTopology();
    });

    const stopTopologyRefresh = startPolling(loadTopology, TOPOLOGY_REFRESH_MS, { immediate: false });

    return () => {
      offRefresh();
      stopTopologyRefresh();
    };
  });
</script>

{#snippet viewSwitch()}
  <SegmentedControl ariaLabel="Topology view" options={TOPOLOGY_VIEWS} value={topologyView} onchange={changeTopologyView} />
{/snippet}

<div class="overview">
  <div class="overview__head" data-tour="health">
    <h1>Overview</h1>
    {#if haveFabric && topologyGraphs}
      <div class="overview__health">
        {#each impacts as entry (entry.fabric)}
          <FabricHealthBar impact={entry.impact} fabric={multiFabric ? entry.fabric : ''} />
        {/each}
      </div>
      <div class="overview__actions">
        {#if problems.length > 0}
          <button
            class="btn btn-sm overview__problems"
            class:overview__problems--danger={errorCount > 0}
            type="button"
            onclick={() => (dialog = 'problems')}
          >
            <NavIcon name="alert" size={16} />
            {problems.length} problem{problems.length === 1 ? '' : 's'}
          </button>
        {/if}
        {#if maintenance.length > 0}
          <button class="btn btn-secondary btn-sm" type="button" onclick={() => (dialog = 'problems')}>
            {maintenance.length} in maintenance
          </button>
        {/if}
        <button class="btn btn-ghost btn-sm" type="button" onclick={() => (dialog = 'events')}>
          <NavIcon name="history" size={16} /> Events{eventCount > 0 ? ` (${eventCount})` : ''}
        </button>
        <button class="btn btn-secondary btn-sm" type="button" disabled={checking} onclick={checkFabric}>
          <NavIcon name="check" size={16} /> {checking ? 'Checking…' : 'Check fabric'}
        </button>
      </div>
    {/if}
  </div>

  <section class="overview__topology" data-tour="topology" aria-label="Fabric topology" bind:this={topologySection}>
    {#if loadingTopology}
      <Skeleton height="480px" />
    {:else if topologyError}
      <EmptyState tone="danger" icon="alert" title="Topology unavailable" description={topologyError} />
    {:else if topologyGraphs && topologyGraphs.length === 0}
      <EmptyState icon="services" title="No fabric yet" description="Create a fabric through RESTCONF or a startup file, then add switches, links and servers." />
    {:else if topologyGraphs}
      {#each topologyGraphs as graph, index (graph.fabric)}
        {#if topologyView === 'table'}
          <TopologyTable {graph} note={topologyNote} lead={index === 0 ? viewSwitch : undefined} showFabric={multiFabric} />
        {:else}
          <TopologyMap
            {graph}
            {devices}
            note={topologyNote}
            view={topologyView}
            pin={shownPin?.fabric === graph.fabric ? shownPin : null}
            onclearpin={() => (shownProblem = null)}
            lead={index === 0 ? viewSwitch : undefined}
            showFabric={multiFabric}
          />
        {/if}
      {/each}
    {/if}
  </section>
</div>

<Dialog
  open={dialog === 'problems'}
  title="Problems"
  subtitle={problems.length === 0
    ? 'None apart from maintenance'
    : `${problems.length} problem${problems.length === 1 ? '' : 's'}${errorCount > 0 ? `, ${errorCount} error${errorCount === 1 ? '' : 's'}` : ''}`}
  onclose={() => (dialog = null)}
>
  {#each impacts as entry (entry.fabric)}
    {#if entry.impact.level === 'degraded' || entry.impact.level === 'outage'}
      <FabricImpact impact={entry.impact} fabric={multiFabric ? entry.fabric : ''} meters={false} />
    {/if}
  {/each}
  <FabricProblems
    problems={allProblems}
    {maintenance}
    {liveState}
    showFabric={multiFabric}
    shown={shownProblem?.id ?? null}
    onshow={showProblem}
  />
</Dialog>

<Dialog
  open={dialog === 'events'}
  title="Recent events"
  subtitle="Status changes of links, servers, networks and VRFs. DORSI keeps the last 500 in memory, not across restarts."
  onclose={() => (dialog = null)}
>
  {#each topologyGraphs ?? [] as graph (graph.fabric)}
    <FabricEvents events={graph.events} fabric={multiFabric ? graph.fabric : ''} />
  {/each}
</Dialog>

<Dialog open={dialog === 'check'} title="Check fabric" onclose={() => (dialog = null)}>
  {#if checkReport}
    <FabricCheck report={checkReport} running={checking} onrun={checkFabric} />
  {:else}
    <Skeleton variant="rows" rows={4} />
  {/if}
</Dialog>

<style>
  .overview {
    display: grid;
    gap: 16px;
  }

  .overview__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 20px;
  }

  .overview__health {
    display: grid;
    gap: 6px;
    min-width: 0;
  }

  .overview__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }

  .overview__actions .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .overview__problems {
    color: var(--sw-warning);
    border-color: var(--sw-warning);
    background: var(--sw-warning-dim);
  }

  .overview__problems--danger {
    color: var(--sw-danger);
    border-color: rgb(var(--sw-danger-rgb) / 0.9);
    background: rgb(var(--sw-danger-rgb) / 0.12);
  }

  .overview__topology {
    display: grid;
    gap: 24px;
  }

  @media (max-width: 720px) {
    .overview__actions {
      margin-left: 0;
    }
  }
</style>
