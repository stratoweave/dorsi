<script lang="ts">
  import StatusPill from '$lib/core/ui/StatusPill.svelte';
  import { reportText } from '$lib/core/topology/checks';

  import type { CheckStatus, FabricCheckReport } from '$lib/core/topology/checks';
  import type { StatusTone } from '$lib/core/ui/tones';

  let {
    report,
    running = false,
    onrun,
    onclose
  }: {
    report: FabricCheckReport;
    running?: boolean;
    onrun: () => void;
    /** Without it there is no Close button, such as in a dialog that has its own. */
    onclose?: () => void;
  } = $props();

  const TONE: Record<CheckStatus, StatusTone> = { pass: 'success', warn: 'warning', fail: 'danger', unknown: 'neutral' };
  const LABEL: Record<CheckStatus, string> = { pass: 'Pass', warn: 'Warning', fail: 'Fail', unknown: 'No state' };
  const VERDICT: Record<CheckStatus, string> = {
    pass: 'The fabric is as described',
    warn: 'The fabric works, not fully',
    fail: 'The fabric has failures',
    unknown: 'Not enough state to judge'
  };

  let copied = $state(false);
  let passed = $derived(report.checks.filter((item) => item.status === 'pass').length);
  let time = $derived(report.time.toISOString().slice(11, 19));

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(reportText(report));
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      copied = false;
    }
  }
</script>

<div class="check card" class:check--fail={report.status === 'fail'} class:check--warn={report.status === 'warn'} class:check--pass={report.status === 'pass'}>
  <div class="check__head">
    <StatusPill tone={TONE[report.status]} label={LABEL[report.status]} />
    <span class="check__verdict">{VERDICT[report.status]}</span>
    <span class="check__meta">{passed} of {report.checks.length} checks passed · at {time} UTC</span>
    <div class="check__actions">
      <button class="btn btn-secondary btn-sm" type="button" onclick={copy}>{copied ? 'Copied' : 'Copy report'}</button>
      <button class="btn btn-secondary btn-sm" type="button" disabled={running} onclick={onrun}>{running ? 'Checking…' : 'Run again'}</button>
      {#if onclose}
        <button class="btn btn-ghost btn-sm" type="button" aria-label="Close the check" onclick={onclose}>Close</button>
      {/if}
    </div>
  </div>

  <ul class="check__list">
    {#each report.checks as item (item.id)}
      <li class="check__item">
        <span class="check__status"><StatusPill tone={TONE[item.status]} label={LABEL[item.status]} /></span>
        <span class="check__title">{item.title}</span>
        <span class="check__summary">{item.summary}</span>
        {#if item.details.length > 0}
          <ul class="check__details">
            {#each item.details as detail (detail)}
              <li>{detail}</li>
            {/each}
          </ul>
        {/if}
      </li>
    {/each}
  </ul>

  <p class="check__note">
    From the state DORSI reads from the switches, a few seconds old. No traffic is sent: it shows what DORSI sees, not
    that packets get through.
  </p>
</div>

<style>
  .check {
    display: grid;
    gap: 12px;
    padding: 14px 16px;
    border-left: 3px solid var(--sw-border-subtle);
  }

  .check--pass {
    border-left-color: var(--sw-success);
  }

  .check--warn {
    border-left-color: var(--sw-warning);
  }

  .check--fail {
    border-left-color: rgb(var(--sw-danger-rgb) / 0.9);
  }

  .check__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
  }

  .check__verdict {
    color: var(--sw-text-primary);
    font-weight: 600;
    font-size: 14px;
  }

  .check__meta {
    color: var(--sw-text-muted);
    font-size: 12px;
  }

  .check__actions {
    display: flex;
    gap: 8px;
    margin-left: auto;
  }

  .check__list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
  }

  .check__item {
    display: grid;
    grid-template-columns: 96px minmax(180px, 240px) 1fr;
    align-items: baseline;
    gap: 4px 12px;
    padding: 8px 0;
    border-top: 1px solid var(--sw-border-subtle);
    font-size: 13px;
  }

  .check__title {
    color: var(--sw-text-primary);
    font-weight: 600;
  }

  .check__summary {
    color: var(--sw-text-secondary);
  }

  .check__details {
    grid-column: 2 / -1;
    margin: 2px 0 0;
    padding-left: 18px;
    color: var(--sw-text-primary);
    font-family: var(--sw-font-mono);
    font-size: 12px;
    overflow-wrap: anywhere;
  }

  .check__note {
    margin: 0;
    color: var(--sw-text-muted);
    font-size: 12px;
  }

  @media (max-width: 720px) {
    .check__item {
      grid-template-columns: 1fr;
    }

    .check__details {
      grid-column: 1;
    }

    .check__actions {
      margin-left: 0;
    }
  }
</style>
