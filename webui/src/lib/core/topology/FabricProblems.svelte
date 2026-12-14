<script lang="ts">
  import EmptyState from '$lib/core/ui/EmptyState.svelte';
  import StatusPill from '$lib/core/ui/StatusPill.svelte';
  import { appHref } from '$lib/core/util/nav';

  import type { FabricProblem } from '$lib/core/topology/problems';

  let {
    problems,
    liveState,
    showFabric = false,
    shown = null,
    onshow
  }: {
    problems: FabricProblem[];
    /** Whether any link reports live state; without it there is nothing to judge by. */
    liveState: boolean;
    showFabric?: boolean;
    /** The id of the problem the map shows. */
    shown?: string | null;
    /** Shows a problem on the map; without it there is no button. */
    onshow?: (problem: FabricProblem) => void;
  } = $props();
</script>

{#if problems.length === 0 && !liveState}
  <EmptyState compact icon="alert" title="No live state yet" description="No fabric link reports its state, so problems cannot be detected. The devices may be unreachable or mocked." />
{:else if problems.length === 0}
  <EmptyState compact icon="check" title="No problems detected" description="Every fabric and server link with live state is up and cabled as described, and every fabric link has its eBGP session." />
{:else}
  <ul class="problems card">
    {#each problems as problem (problem.id)}
      <li class="problem" class:problem--danger={problem.severity === 'danger'} class:problem--warning={problem.severity === 'warning'}>
        <div class="problem__head">
          <StatusPill tone={problem.severity} label={problem.severity === 'danger' ? 'Error' : 'Warning'} />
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
        <p class="problem__hint">{problem.hint}</p>
      </li>
    {/each}
  </ul>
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
