<script lang="ts">
  import { invalidate } from '$app/navigation';
  import { onMount } from 'svelte';

  import { getServiceModule } from '$lib/core/registry/service-modules';
  import { formatServiceRouteId, getRoutePathKey } from '$lib/core/registry/types';
  import { getListEntryPath, restconfDelete } from '$lib/core/restconf/client';
  import ConfirmDialog from '$lib/core/ui/ConfirmDialog.svelte';
  import EmptyState from '$lib/core/ui/EmptyState.svelte';
  import StatusBanner from '$lib/core/ui/StatusBanner.svelte';
  import { StatusFlash } from '$lib/core/ui/status-flash.svelte';
  import { onGlobalRefresh } from '$lib/core/util/global-refresh';
  import { appHref } from '$lib/core/util/nav';

  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  let removingId = $state('');
  const status = new StatusFlash();
  let pendingRemoval: { id: string; label: string } | null = $state(null);

  let serviceModule = $derived(getServiceModule(data.moduleId));
  let items = $derived(data.items);
  let error = $derived(data.loadError);
  let hasBadges = $derived(items.some((item) => (item.badges?.length ?? 0) > 0));
  let fabrics = $derived([...new Set(items.map((item) => item.fabric).filter((f): f is string => Boolean(f)))]);
  // "7 switches in fabric dc1"
  let countText = $derived.by(() => {
    const noun = (serviceModule?.navLabel ?? serviceModule?.collectionLabel ?? 'entries').toLowerCase();
    const one = noun.replace(/(?:(?<=ch|sh|x)e)?s$/, '');
    const where = fabrics.length === 1 ? ` in fabric ${fabrics[0]}` : fabrics.length > 1 ? ` in ${fabrics.length} fabrics` : '';
    return `${items.length} ${items.length === 1 ? one : noun}${where}`;
  });

  onMount(() => onGlobalRefresh(() => invalidate(`data:services:${data.moduleId}`)));

  function openRemoval(item: { id: string; label: string }): void {
    pendingRemoval = item;
  }

  async function confirmRemoval(): Promise<void> {
    if (!serviceModule?.deletable || !pendingRemoval) {
      return;
    }

    const item = pendingRemoval;
    pendingRemoval = null;
    const displayId = formatServiceRouteId(serviceModule, item.id);

    try {
      removingId = item.id;
      status.set(null);
      await restconfDelete(
        getListEntryPath(serviceModule.restconfRoot, getRoutePathKey(serviceModule, item.id))
      );
      await invalidate(`data:services:${data.moduleId}`);
      status.flash(`Removed ${displayId}.`);
    } catch (removeError) {
      status.error(
        removeError instanceof Error ? removeError.message : 'Failed to remove service.'
      );
    } finally {
      removingId = '';
    }
  }
</script>

{#if serviceModule}
  <div class="page-header">
    <div>
      <h1>{serviceModule.navLabel ?? serviceModule.title}</h1>
      {#if items.length > 0}
        <p>{countText}</p>
      {/if}
    </div>
    <div>
      <a class="btn btn-primary" href={appHref(`/services/${serviceModule.id}/new`)} data-tour="service-create">Create new</a>
    </div>
  </div>

  <div class="service-status">
    <StatusBanner message={status.message} />
  </div>

  {#if error}
    <EmptyState tone="danger" icon="alert" title="Could not load {serviceModule.collectionLabel.toLowerCase()}" description={error} />
  {:else if !serviceModule.list}
    <p class="text-muted">This module has no list.</p>
  {:else if items.length === 0}
    <p class="text-muted">
      No {serviceModule.collectionLabel.toLowerCase()} yet.
      <a href={appHref(`/services/${serviceModule.id}/new`)}>Create one</a>
    </p>
  {:else}
    <section class="card entries" data-tour="service-list">
      <div class="entries__scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              {#if hasBadges}<th scope="col">Details</th>{/if}
              {#if fabrics.length > 0}<th scope="col">Fabric</th>{/if}
              <th scope="col"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {#each items as item (item.id)}
              <tr>
                <td>
                  <a class="entries__name" href={appHref(`/services/${serviceModule.id}/${encodeURIComponent(item.id)}`)}>{item.label}</a>
                  {#if item.description}<span class="entries__note">{item.description}</span>{/if}
                </td>
                {#if hasBadges}
                  <td>
                    {#each item.badges ?? [] as badge, i (badge.text)}
                      {#if i > 0}<span class="entries__sep">·</span>{/if}
                      <span class:entries__badge--attention={badge.tone === 'unknown' || badge.tone === 'down'} title={badge.title || undefined}>{badge.text}</span>
                    {/each}
                  </td>
                {/if}
                {#if fabrics.length > 0}<td>{item.fabric ?? ''}</td>{/if}
                <td class="entries__actions">
                  <a href={appHref(`/services/${serviceModule.id}/new?clone=${encodeURIComponent(item.id)}`)}>Clone</a>
                  {#if serviceModule.deletable}
                    <button class="entries__remove" type="button" disabled={Boolean(removingId)} onclick={() => openRemoval(item)}>
                      {removingId === item.id ? 'Removing…' : 'Remove'}
                    </button>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/if}

  <ConfirmDialog
    open={pendingRemoval !== null}
    title={pendingRemoval ? `Remove ${formatServiceRouteId(serviceModule, pendingRemoval.id)}?` : 'Remove service?'}
    message="This removes the RESTCONF entry for this service."
    confirmLabel="Remove"
    oncancel={() => (pendingRemoval = null)}
    onconfirm={confirmRemoval}
  />
{/if}

<style>
  .service-status:not(:empty) {
    margin-bottom: 1rem;
  }

  .entries__scroll {
    overflow-x: auto;
  }

  /* As the devices table: sentence case and close rows. */
  .entries th {
    text-transform: none;
    letter-spacing: 0;
    font-size: 12px;
    font-weight: 500;
  }

  .entries td {
    padding-top: 9px;
    padding-bottom: 9px;
    white-space: nowrap;
  }

  .entries__name {
    font-weight: 600;
    color: var(--sw-text-primary);
    text-decoration: none;
  }

  .entries__name:hover {
    color: var(--sw-accent);
    text-decoration: underline;
  }

  .entries__note {
    margin-left: 8px;
    color: var(--sw-text-muted);
  }

  .entries__sep {
    margin: 0 6px;
    color: var(--sw-text-muted);
  }

  .entries__badge--attention {
    color: var(--sw-warning);
  }

  .entries__actions {
    width: 1%;
    text-align: right;
  }

  .entries__actions a,
  .entries__remove {
    font-size: 13px;
  }

  .entries__actions a {
    text-decoration: none;
  }

  .entries__actions a:hover {
    text-decoration: underline;
  }

  .entries__remove {
    margin-left: 14px;
    padding: 0;
    border: none;
    background: none;
    font-family: inherit;
    color: var(--sw-danger);
    cursor: pointer;
  }

  .entries__remove:hover:not(:disabled) {
    text-decoration: underline;
  }

  .entries__remove:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
