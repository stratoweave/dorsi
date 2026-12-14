<script lang="ts">
  import EmptyState from '$lib/core/ui/EmptyState.svelte';
  import StatusPill from '$lib/core/ui/StatusPill.svelte';
  import { appHref } from '$lib/core/util/nav';

  import { activeProblems } from '$lib/core/topology/problems';

  import type { FabricProblem } from '$lib/core/topology/problems';

  let {
    problems: allProblems,
    maintenance = [],
    liveState,
    showFabric = false,
    shown = null,
    onshow
  }: {
    /** Every problem, those a switch in maintenance explains too: they are shown apart. */
    problems: FabricProblem[];
    /** The switches in maintenance. */
    maintenance?: { fabric: string; name: string }[];
    /** Whether any link reports live state; without it there is nothing to judge by. */
    liveState: boolean;
    showFabric?: boolean;
    /** The id of the problem the map shows. */
    shown?: string | null;
    /** Shows a problem on the map; without it there is no button. */
    onshow?: (problem: FabricProblem) => void;
  } = $props();

  let problems = $derived(activeProblems(allProblems));
  let expected = $derived(allProblems.filter((problem) => problem.maintenance.length > 0));

  function expectedOn(fabric: string, name: string): number {
    return expected.filter((problem) => problem.fabric === fabric && problem.maintenance.includes(name)).length;
  }
</script>

{#snippet problemItem(problem: FabricProblem, muted: boolean)}
  <li
    class="problem"
    class:problem--danger={!muted && problem.severity === 'danger'}
    class:problem--warning={!muted && problem.severity === 'warning'}
    class:problem--muted={muted}
  >
    <div class="problem__head">
      {#if muted}
        <StatusPill tone="neutral" label="Expected" />
      {:else}
        <StatusPill tone={problem.severity} label={problem.severity === 'danger' ? 'Error' : 'Warning'} />
      {/if}
      <a class="problem__title" href={appHref(problem.href)}>{problem.title}</a>
      {#if showFabric}
        <span class="problem__fabric">{problem.fabric}</span>
      {/if}
      {#if onshow}
        <button
          class="btn btn-secondary btn-sm problem__show"
          class:problem__show--active={shown === problem.id}
          type="button"
          aria-pressed={shown === problem.id}
          onclick={() => onshow(problem)}
        >{shown === problem.id ? 'On the map' : 'Show on map'}</button>
      {/if}
    </div>
    {#each problem.detail as line (line)}
      <p class="problem__detail">{line}</p>
    {/each}
    {#if problem.impact && problem.impact.length > 0}
      <div class="problem__impact">
        <span class="problem__impact-label">Impact</span>
        <ul>
          {#each problem.impact as line (line)}
            <li>{line}</li>
          {/each}
        </ul>
      </div>
    {/if}
    {#if muted}
      <p class="problem__hint">Expected while {problem.maintenance.join(' and ')} {problem.maintenance.length === 1 ? 'is' : 'are'} in maintenance.</p>
    {:else}
      <p class="problem__hint">{problem.hint}</p>
    {/if}
  </li>
{/snippet}

{#if maintenance.length > 0}
  <ul class="problems card maintenance">
    {#each maintenance as item (`${item.fabric}|${item.name}`)}
      {@const count = expectedOn(item.fabric, item.name)}
      <li class="problem problem--maintenance">
        <div class="problem__head">
          <StatusPill tone="warning" label="Maintenance" />
          <a class="problem__title" href={appHref(`/services/ip-fabric-switch/${encodeURIComponent(`${item.fabric},${item.name}`)}`)}>{item.name} is in maintenance</a>
          {#if showFabric}
            <span class="problem__fabric">{item.fabric}</span>
          {/if}
        </div>
        <p class="problem__detail">
          DORSI drains it: traffic takes the paths around it{count > 0 ? `, and its ${count} problem${count === 1 ? ' is' : 's are'} shown apart as expected` : ''}.
        </p>
        <p class="problem__hint">Clear maintenance on the switch once the work is done, so that traffic comes back to it.</p>
      </li>
    {/each}
  </ul>
{/if}

{#if problems.length === 0 && !liveState && expected.length === 0}
  <EmptyState compact icon="alert" title="No live state yet" description="No fabric link reports its state, so problems cannot be detected. The devices may be unreachable or mocked." />
{:else if problems.length === 0}
  <EmptyState
    compact
    icon="check"
    title="No problems detected"
    description={expected.length > 0
      ? 'Apart from the switches in maintenance, every fabric and server link with live state is up and cabled as described, and every fabric link has its eBGP session.'
      : 'Every fabric and server link with live state is up and cabled as described, and every fabric link has its eBGP session.'}
  />
{:else}
  <ul class="problems card">
    {#each problems as problem (problem.id)}
      {@render problemItem(problem, false)}
    {/each}
  </ul>
{/if}

{#if expected.length > 0}
  <details class="expected">
    <summary>Expected during maintenance ({expected.length})</summary>
    <ul class="problems card">
      {#each expected as problem (problem.id)}
        {@render problemItem(problem, true)}
      {/each}
    </ul>
  </details>
{/if}

<style>
  .problems {
    list-style: none;
    margin: 0;
    padding: 0;
    overflow: hidden;
  }

  .problem {
    display: grid;
    gap: 4px;
    padding: 12px 16px;
    border-left: 3px solid transparent;
  }

  .problem + .problem {
    border-top: 1px solid var(--sw-border-subtle);
  }

  .problem--danger {
    border-left-color: rgb(var(--sw-danger-rgb) / 0.9);
  }

  .problem--warning {
    border-left-color: var(--sw-warning);
  }

  .problem--muted {
    border-left-color: var(--sw-border-subtle);
    opacity: 0.8;
  }

  .problem--maintenance {
    border-left-color: var(--sw-warning);
    background: var(--sw-warning-dim);
  }

  .maintenance {
    margin-bottom: 12px;
  }

  .expected {
    margin-top: 12px;
  }

  .expected summary {
    cursor: pointer;
    margin-bottom: 8px;
    color: var(--sw-text-secondary);
    font-size: 13px;
    font-weight: 600;
  }

  .problem__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .problem__title {
    color: var(--sw-text-primary);
    font-family: var(--sw-font-mono);
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
    overflow-wrap: anywhere;
  }

  .problem__title:hover {
    color: var(--sw-accent);
  }

  .problem__show {
    margin-left: auto;
  }

  .problem__show--active {
    color: var(--sw-accent);
    border-color: var(--sw-accent-dim);
  }

  .problem__impact {
    display: flex;
    gap: 10px;
    align-items: baseline;
    margin: 2px 0;
    padding: 6px 10px;
    border-radius: 6px;
    background: rgb(var(--sw-navy-rgb) / 0.6);
    border: 1px solid var(--sw-border-subtle);
  }

  .problem__impact-label {
    flex: none;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--sw-text-muted);
  }

  .problem__impact ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 2px;
    font-size: 13px;
    color: var(--sw-text-primary);
  }

  .problem__fabric {
    font-size: 12px;
    color: var(--sw-text-muted);
  }

  .problem__detail,
  .problem__hint {
    margin: 0;
    font-size: 13px;
    overflow-wrap: anywhere;
  }

  .problem__detail {
    color: var(--sw-text-primary);
  }

  .problem__hint {
    color: var(--sw-text-secondary);
  }
</style>
