<script lang="ts">
  import {
    TOPOLOGY_LABEL_HEIGHT,
    TOPOLOGY_SERVER_HEIGHT,
    TOPOLOGY_SERVER_WIDTH,
    TOPOLOGY_SWITCH_HEIGHT,
    TOPOLOGY_SWITCH_WIDTH
  } from '$lib/core/topology/model';
  import { focusOf, primaryKey } from '$lib/core/topology/focus';
  import { configDriftSeverity } from '$lib/core/topology/problems';
  import { OVERLAY_ALL, buildOverlayView, overlayOptions, parseSelection } from '$lib/core/topology/overlay-view';
  import { COLOR_BY_OPTIONS, fabricLinkTone, serverLinkTone, vendorOf, vendorsIn } from '$lib/core/topology/underlay-view';
  import SegmentedControl from '$lib/core/ui/SegmentedControl.svelte';
  import { appHref } from '$lib/core/util/nav';

  import type { DeviceSummary } from '$lib/core/orchestron/client';
  import type { MapTarget } from '$lib/core/topology/focus';
  import type { OverlayTone } from '$lib/core/topology/overlay-view';
  import type { ColorBy, LineTone } from '$lib/core/topology/underlay-view';
  import type { TopologyGraph, TopologyPortLabel, TopologyView } from '$lib/core/topology/model';

  let {
    graph,
    devices = [],
    note = '',
    view = 'underlay',
    pin = null,
    onclearpin
  }: {
    graph: TopologyGraph;
    devices?: DeviceSummary[];
    note?: string;
    view?: TopologyView;
    /** Kept in focus until cleared, such as a problem shown on the map; a new object each time it is set. */
    pin?: { target: MapTarget; label: string; overlayKey?: string } | null;
    onclearpin?: () => void;
  } = $props();

  let hovered = $state<MapTarget | null>(null);
  // What the pointer is on wins over the pin, while it is there
  let focus = $derived(focusOf(graph, hovered) ?? focusOf(graph, pin?.target ?? null));
  let pinPrimary = $derived(focusOf(graph, pin?.target ?? null)?.primary ?? null);

  let canvas: HTMLDivElement | undefined = $state();

  // A new pin selects its network or VRF on the overlay map and brings its target into sight
  $effect(() => {
    if (!pin) return;
    if (pin.overlayKey) selectionKey = pin.overlayKey;
    const element = canvas?.querySelector('.topology__primary');
    element?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  });

  function hover(target: MapTarget | null): void {
    hovered = target;
  }

  /** dim, when another part of the map is in focus; primary, when this is what is in focus. */
  function focusClass(inFocus: boolean, key: string): string {
    if (!focus) return '';
    if (!inFocus) return 'topology__dim';
    return key === focus.primary || key === pinPrimary ? 'topology__primary' : '';
  }

  let overlay = $derived(view === 'overlay');
  let selectionKey = $state(OVERLAY_ALL);
  // A network or VRF that is gone falls back to all
  let selection = $derived(parseSelection(graph, selectionKey));
  let options = $derived(overlayOptions(graph));
  let overlayView = $derived(overlay ? buildOverlayView(graph, selection) : null);
  let colorBy = $state<ColorBy>('status');
  let byVendor = $derived(!overlay && colorBy === 'vendor');
  let vendors = $derived(vendorsIn(graph.switches.map((node) => node.type)));
  let tenantCount = $derived(new Set([...graph.networks, ...graph.vrfs].map((entry) => entry.tenant)).size);

  let deviceByName = $derived(new Map(devices.map((device) => [device.name, device])));
  let switchCount = $derived(graph.switches.length);
  let linkCount = $derived(graph.links.length);
  let serverCount = $derived(graph.servers.length);
  let linksUp = $derived(graph.links.filter((link) => link.status === 'up').length);
  // A miscabled link is usually down too; it counts once, as miscabled
  let linksDown = $derived(graph.links.filter((link) => link.status === 'down' && link.cablingStatus !== 'mismatch').length);
  let linksMiscabled = $derived(graph.links.filter((link) => link.cablingStatus === 'mismatch').length);

  function noConfig(name: string): boolean {
    return deviceByName.get(name)?.hasRunningConfig === false;
  }

  function pending(name: string): boolean {
    return (deviceByName.get(name)?.pendingApprovals ?? 0) > 0;
  }

  function subtitle(role: string, id: number | null): string {
    return id === null ? role : `${role} · id ${id}`;
  }

  function lineClass(tone: LineTone): string {
    return tone === 'unknown' || tone === 'plain' ? '' : `topology__link--${tone}`;
  }

  function toneClass(tone: OverlayTone | undefined): string {
    return `topology__ov topology__ov--${tone ?? 'none'}`;
  }
</script>

{#snippet portLabel(label: TopologyPortLabel)}
  <g class="topology__port-group" transform={`translate(${label.x}, ${label.y})`}>
    <rect
      class="topology__port-bg"
      x={-label.width / 2}
      y={-TOPOLOGY_LABEL_HEIGHT / 2}
      width={label.width}
      height={TOPOLOGY_LABEL_HEIGHT}
      rx="8"
    ></rect>
    <text class="topology__port" text-anchor="middle">{label.text}</text>
  </g>
{/snippet}

<div class="topology">
  <div class="topology__summary">
    <span class="pill"><span class="dot"></span>{graph.fabric}</span>
    {#if overlayView}
    <span class="pill"><span class="dot"></span>{tenantCount} tenant{tenantCount === 1 ? '' : 's'}</span>
    <span class="pill"><span class="dot"></span>{graph.networks.length} network{graph.networks.length === 1 ? '' : 's'}</span>
    <span class="pill"><span class="dot"></span>{graph.vrfs.length} VRF{graph.vrfs.length === 1 ? '' : 's'}</span>
    {#if overlayView.counts.up > 0}
      <span class="pill pill--up"><span class="dot"></span>{overlayView.counts.up} placement{overlayView.counts.up === 1 ? '' : 's'} up</span>
    {/if}
    {#if overlayView.counts.down > 0}
      <span class="pill pill--down"><span class="dot"></span>{overlayView.counts.down} down</span>
    {/if}
    {#if overlayView.counts.unknown > 0}
      <span class="pill"><span class="dot"></span>{overlayView.counts.unknown} without state</span>
    {/if}
    {:else}
    <span class="pill"><span class="dot"></span>{switchCount} switches</span>
    <span class="pill"><span class="dot"></span>{linkCount} fabric links</span>
    {#if linksUp > 0}
      <span class="pill pill--up"><span class="dot"></span>{linksUp} up</span>
    {/if}
    {#if linksDown > 0}
      <span class="pill pill--down"><span class="dot"></span>{linksDown} down</span>
    {/if}
    {#if linksMiscabled > 0}
      <span class="pill pill--miscabled"><span class="dot"></span>{linksMiscabled} miscabled</span>
    {/if}
    <span class="pill"><span class="dot"></span>{serverCount} servers</span>
    {/if}
    {#if !overlay}
      <div class="topology__colorby">
        <SegmentedControl label="Color by" options={COLOR_BY_OPTIONS} value={colorBy} onchange={(next) => (colorBy = next)} />
      </div>
    {/if}
    {#if overlay}
      <label class="topology__select">
        <span>Show</span>
        <select bind:value={selectionKey} disabled={graph.networks.length + graph.vrfs.length === 0}>
          <option value={OVERLAY_ALL}>All networks and VRFs</option>
          {#if options.networks.length > 0}
            <optgroup label="Networks">
              {#each options.networks as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </optgroup>
          {/if}
          {#if options.vrfs.length > 0}
            <optgroup label="VRFs">
              {#each options.vrfs as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </optgroup>
          {/if}
        </select>
      </label>
    {/if}
  </div>

  {#if pin && pinPrimary}
    <div class="topology__pin" role="status">
      <span class="topology__pin-label">On the map: <strong>{pin.label}</strong></span>
      {#if onclearpin}
        <button class="btn btn-secondary btn-sm" type="button" onclick={onclearpin}>Clear</button>
      {/if}
    </div>
  {/if}

  <div class="card topology__canvas-card">
    <div class="card-body topology__canvas-wrap" bind:this={canvas}>
      <svg
        class="topology__svg"
        viewBox={`0 0 ${graph.width} ${graph.height}`}
        width={graph.width}
        height={graph.height}
        style={`width: ${graph.width}px; height: ${graph.height}px; min-width: 100%;`}
        class:topology__svg--overlay={overlay}
        aria-label={overlay ? `EVPN-VXLAN overlay of fabric ${graph.fabric}` : `Topology of fabric ${graph.fabric}`}
        role="img"
      >
        <g class="topology__tiers">
          {#each graph.tiers as tier (tier.label)}
            <line class="topology__tier-line" x1="110" y1={tier.y} x2={graph.width - 20} y2={tier.y}></line>
            <text class="topology__tier-label" x="16" y={tier.y} dominant-baseline="middle">{tier.label}</text>
          {/each}
        </g>

        <g class="topology__links">
          {#each graph.links as link (link.id)}
            <a
              href={appHref(`/services/ip-fabric-link/${encodeURIComponent(link.routeId)}`)}
              class={`topology__link-link ${focusClass(focus?.links.has(link.id) ?? false, primaryKey('link', link.id))}`}
              onmouseenter={() => hover({ kind: 'link', id: link.id })}
              onmouseleave={() => hover(null)}
              onfocus={() => hover({ kind: 'link', id: link.id })}
              onblur={() => hover(null)}
              aria-label={`Open fabric link ${link.lowerSwitch} ${link.lowerPort} ↔ ${link.upperSwitch} ${link.upperPort}, status ${link.status}`}
            >
              <title>{`${link.lowerSwitch} ${link.lowerPort} ↔ ${link.upperSwitch} ${link.upperPort}: interfaces ${link.linkStatus}, eBGP ${link.bgpStatus}${link.cablingStatus ? `, cabling ${link.cablingStatus}` : ''}`}</title>
              <line
                x1={link.x1}
                y1={link.y1}
                x2={link.x2}
                y2={link.y2}
                class={`topology__link ${overlay ? '' : lineClass(fabricLinkTone(link, colorBy))}`}
              ></line>
              <line x1={link.x1} y1={link.y1} x2={link.x2} y2={link.y2} class="topology__link-hit"></line>
              {#if !overlay}
                {@render portLabel(link.lowerLabel)}
                {@render portLabel(link.upperLabel)}
              {/if}
            </a>
          {/each}

          {#each graph.servers as server (server.name)}
            {#each server.links as link (link.id)}
              {@const linkFocus = focusClass(focus?.serverLinks.has(link.id) ?? false, primaryKey('server-link', link.id))}
              {#if overlayView}
                <g class={`${toneClass(overlayView.serverLinks.get(link.id))} ${linkFocus}`}>
                  <line x1={link.x1} y1={link.y1} x2={link.x2} y2={link.y2} class="topology__ov-link"></line>
                </g>
              {:else}
                <g class={`topology__server-link-group ${linkFocus}`}>
                  <line
                    x1={link.x1}
                    y1={link.y1}
                    x2={link.x2}
                    y2={link.y2}
                    class={`topology__link topology__link--server ${lineClass(serverLinkTone(link, colorBy))}`}
                  ></line>
                  {@render portLabel(link.serverLabel)}
                  {@render portLabel(link.switchLabel)}
                </g>
              {/if}
            {/each}
          {/each}
        </g>

        <g class="topology__servers">
          {#each graph.servers as server (server.name)}
            {@const ov = overlayView?.servers.get(server.name)}
            <a
              href={appHref(`/services/ip-fabric-server/${encodeURIComponent(server.routeId)}`)}
              class={focusClass(focus?.servers.has(server.name) ?? false, primaryKey('server', server.name))}
              onmouseenter={() => hover({ kind: 'server', name: server.name })}
              onmouseleave={() => hover(null)}
              onfocus={() => hover({ kind: 'server', name: server.name })}
              onblur={() => hover(null)}
            >
              {#if ov}<title>{ov.title}</title>{/if}
              <g class={`topology__server ${ov ? toneClass(ov.tone) : ''}`} transform={`translate(${server.x}, ${server.y})`}>
                <rect
                  class="topology__server-core"
                  x={-TOPOLOGY_SERVER_WIDTH / 2}
                  y={-TOPOLOGY_SERVER_HEIGHT / 2}
                  width={TOPOLOGY_SERVER_WIDTH}
                  height={TOPOLOGY_SERVER_HEIGHT}
                  rx="8"
                ></rect>
                <text class="topology__server-name" text-anchor="middle">
                  <tspan x="0" y="-2">{server.name}</tspan>
                  <tspan x="0" y="11">{ov ? ov.subtitle : server.profile}</tspan>
                </text>
              </g>
            </a>
          {/each}
        </g>

        <g class="topology__switches">
          {#each graph.switches as node (node.name)}
            {@const ov = overlayView?.switches.get(node.name)}
            {@const vendor = vendorOf(node.type)}
            {@const drift = overlay ? null : configDriftSeverity(node.configDrift)}
            <a
              href={appHref(`/devices/${encodeURIComponent(node.name)}`)}
              class={focusClass(focus?.switches.has(node.name) ?? false, primaryKey('switch', node.name))}
              onmouseenter={() => hover({ kind: 'switch', name: node.name })}
              onmouseleave={() => hover(null)}
              onfocus={() => hover({ kind: 'switch', name: node.name })}
              onblur={() => hover(null)}
            >
              {#if ov}
                <title>{ov.title}</title>
              {:else}
                <title>{`${node.name}: ${node.role}${node.id === null ? '' : `, id ${node.id}`}, ${vendor.label} (${node.type || 'no type'})${drift ? `\nConfiguration changed outside DORSI${node.configDrift?.status === 'not-restored' ? ', not restored' : node.configDrift?.status === 'restored' ? ', restored' : ''}` : ''}${node.configApply?.status === 'not-applied' ? '\nHas not taken its configuration' : ''}${node.maintenance ? '\nIn maintenance: drained, traffic goes around it' : ''}`}</title>
              {/if}
              <g
                class={`topology__switch ${ov ? toneClass(ov.tone) : ''} ${byVendor ? `topology__vendor topology__vendor--${vendor.key}` : ''}`}
                class:topology__switch--noconfig={!ov && !byVendor && noConfig(node.name)}
                class:topology__switch--pending={!ov && !byVendor && pending(node.name)}
                class:topology__switch--maintenance={node.maintenance}
                transform={`translate(${node.x}, ${node.y})`}
              >
                <rect
                  class="topology__switch-core"
                  x={-TOPOLOGY_SWITCH_WIDTH / 2}
                  y={-TOPOLOGY_SWITCH_HEIGHT / 2}
                  width={TOPOLOGY_SWITCH_WIDTH}
                  height={TOPOLOGY_SWITCH_HEIGHT}
                  rx="10"
                ></rect>
                <text class="topology__switch-name" text-anchor="middle">
                  <tspan x="0" y="-3">{node.name}</tspan>
                  <tspan x="0" y="13">{ov ? ov.subtitle : byVendor ? vendor.label : subtitle(node.role, node.id)}</tspan>
                </text>
                {#if drift}
                  <g
                    class={`topology__badge topology__badge--${drift}`}
                    transform={`translate(${TOPOLOGY_SWITCH_WIDTH / 2 - 4}, ${-TOPOLOGY_SWITCH_HEIGHT / 2 + 4})`}
                    aria-hidden="true"
                  >
                    <circle r="8"></circle>
                    <text text-anchor="middle" y="0.5">!</text>
                  </g>
                {/if}
                {#if node.maintenance}
                  <g
                    class="topology__maint"
                    transform={`translate(${-TOPOLOGY_SWITCH_WIDTH / 2 + 4}, ${-TOPOLOGY_SWITCH_HEIGHT / 2 + 4})`}
                    aria-hidden="true"
                  >
                    <rect x="-14" y="-8" width="28" height="16" rx="8"></rect>
                    <text text-anchor="middle" y="0.5">MNT</text>
                  </g>
                {/if}
              </g>
            </a>
          {/each}
        </g>
      </svg>
    </div>
  </div>

  {#snippet lineKey(kind: string, label: string)}
    <li>
      <svg class="topology__key" viewBox="0 0 28 10" aria-hidden="true">
        <line x1="1" y1="5" x2="27" y2="5" class={kind}></line>
      </svg>
      {label}
    </li>
  {/snippet}
  {#snippet boxKey(kind: string, label: string)}
    <li>
      <svg class="topology__key" viewBox="0 0 28 14" aria-hidden="true">
        <rect x="1" y="1" width="26" height="12" rx="3" class={kind}></rect>
      </svg>
      {label}
    </li>
  {/snippet}
  <ul class="topology__legend" aria-label="Legend">
    {#if graph.switches.some((node) => node.maintenance)}
      {@render boxKey('topology__switch-core topology__key-maintenance', 'In maintenance (MNT): drained')}
    {/if}
    {#if overlay}
      {@render boxKey('topology__key-ov topology__key-ov--up', 'Up: interfaces and EVPN')}
      {@render boxKey('topology__key-ov topology__key-ov--down', 'Down')}
      {@render boxKey('topology__key-ov topology__key-ov--unknown', 'No state yet')}
      {@render boxKey('topology__key-ov topology__key-ov--none', 'Not part of the selection')}
      <li class="topology__legend-note">A server line shows its port, or its LAG and ethernet segment; a server takes the worst of its lines and of its networks on its leaves.</li>
    {:else if colorBy === 'vendor'}
      {#each vendors as vendor (vendor.key)}
        <li class={`topology__vendor topology__vendor--${vendor.key}`}>
          <svg class="topology__key" viewBox="0 0 28 14" aria-hidden="true">
            <rect x="1" y="1" width="26" height="12" rx="3" class="topology__switch-core"></rect>
          </svg>
          {vendor.label}
        </li>
      {/each}
    {:else}
      {#if colorBy === 'status'}
        {@render lineKey('topology__link topology__link--up', 'Up: interfaces and eBGP')}
        {@render lineKey('topology__link topology__link--down', 'Down')}
        {@render lineKey('topology__link topology__link--miscabled', 'Miscabled (LLDP)')}
        {@render lineKey('topology__link', 'No live state')}
        {@render lineKey('topology__link topology__link--server', 'Server link')}
      {:else if colorBy === 'cabling'}
        {@render lineKey('topology__link topology__link--up', 'Cabled as described')}
        {@render lineKey('topology__link topology__link--miscabled', 'Miscabled')}
        {@render lineKey('topology__link topology__link--down', 'No LLDP neighbor')}
        {@render lineKey('topology__link', 'Not reported')}
      {:else}
        {@render lineKey('topology__link topology__link--up', colorBy === 'bgp' ? 'eBGP session up' : 'Interfaces up')}
        {@render lineKey('topology__link topology__link--down', colorBy === 'bgp' ? 'eBGP session down' : 'Interfaces down')}
        {@render lineKey('topology__link', 'No live state')}
        {#if colorBy === 'bgp'}
          {@render lineKey('topology__link topology__link--muted', 'Server link (no eBGP)')}
        {/if}
      {/if}
      {@render boxKey('topology__switch-core topology__key-pending', 'Pending approval')}
      {@render boxKey('topology__switch-core topology__key-noconfig', 'No running config')}
    {/if}
    {#if !overlay && graph.switches.some((node) => configDriftSeverity(node.configDrift))}
      <li>
        <svg class="topology__key" viewBox="0 0 28 14" aria-hidden="true">
          <g class="topology__badge topology__badge--warning" transform="translate(14, 7)">
            <circle r="6"></circle>
            <text text-anchor="middle" y="0.5" font-size="9">!</text>
          </g>
        </svg>
        Changed outside DORSI (red: not restored)
      </li>
    {/if}
  </ul>

  {#each graph.warnings as warning (warning)}
    <p class="topology__note topology__note--warning">{warning}</p>
  {/each}
  {#if note}
    <p class="topology__note">{note}</p>
  {/if}
</div>

<style>
  .topology {
    display: grid;
    gap: 14px;
  }

  .topology__summary {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .topology__canvas-card {
    overflow: hidden;
  }

  .topology__canvas-wrap {
    overflow: auto;
    padding: 0;
    background-color: rgb(var(--sw-navy-rgb) / 0.55);
    background-image:
      radial-gradient(600px 320px at 50% 50%, rgb(var(--sw-accent-rgb) / 0.10), transparent 70%),
      linear-gradient(rgb(var(--sw-line-rgb) / 0.04) 1px, transparent 1px),
      linear-gradient(90deg, rgb(var(--sw-line-rgb) / 0.04) 1px, transparent 1px);
    background-size: auto, 32px 32px, 32px 32px;
  }

  .topology__svg {
    display: block;
    width: auto;
    min-width: 100%;
    max-width: none;
    height: auto;
  }

  .topology__tier-line {
    stroke: rgb(var(--sw-line-rgb) / 0.07);
    stroke-width: 1;
    stroke-dasharray: 4 6;
  }

  .topology__tier-label {
    fill: var(--sw-text-muted);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .topology__link-link {
    cursor: pointer;
    text-decoration: none;
  }

  .topology__link {
    stroke: rgb(var(--sw-accent-rgb) / 0.55);
    stroke-width: 1.6;
    transition: stroke 0.15s ease, stroke-width 0.15s ease;
    pointer-events: none;
  }

  .topology__link--up {
    stroke: rgb(var(--sw-success-rgb) / 0.85);
    stroke-width: 2;
  }

  .topology__link--down {
    stroke: rgb(var(--sw-danger-rgb) / 0.9);
    stroke-width: 2;
    stroke-dasharray: 6 4;
  }

  /* After --down: a miscabled link is usually down too, the cabling is the cause */
  .topology__link--miscabled {
    stroke: var(--sw-warning);
    stroke-width: 2.4;
    stroke-dasharray: 2 4;
  }

  .topology__link--muted {
    stroke: rgb(var(--sw-line-rgb) / 0.18);
    stroke-width: 1.2;
    stroke-dasharray: none;
  }

  .topology__link--server {
    stroke: rgb(var(--sw-line-rgb) / 0.30);
    stroke-dasharray: 5 4;
  }

  .topology__link--server.topology__link--up {
    stroke: rgb(var(--sw-success-rgb) / 0.85);
    stroke-width: 2;
    stroke-dasharray: none;
  }

  .topology__link--server.topology__link--muted {
    stroke: rgb(var(--sw-line-rgb) / 0.12);
    stroke-dasharray: 5 4;
  }

  .topology__link--server.topology__link--down {
    stroke: rgb(var(--sw-danger-rgb) / 0.9);
    stroke-width: 2;
    stroke-dasharray: 6 4;
  }

  .topology__link--server.topology__link--miscabled {
    stroke: var(--sw-warning);
    stroke-width: 2.4;
    stroke-dasharray: 2 4;
  }

  .topology__link-hit {
    stroke: transparent;
    stroke-width: 14;
    pointer-events: stroke;
  }

  .topology__link-link:hover .topology__link {
    stroke: var(--sw-accent-bright);
    stroke-width: 2.6;
  }

  .topology__port-bg {
    fill: rgb(var(--sw-navy-rgb) / 0.92);
    stroke: var(--sw-border-subtle);
    stroke-width: 1;
  }

  .topology__port {
    fill: var(--sw-text-secondary);
    font-size: 10px;
    font-family: var(--sw-font-mono);
    dominant-baseline: middle;
    pointer-events: none;
  }

  .topology__port-group {
    pointer-events: none;
  }

  .topology__switch,
  .topology__server {
    cursor: pointer;
  }

  .topology__switch-core {
    fill: rgb(var(--sw-navy-rgb) / 0.92);
    stroke: var(--sw-accent);
    stroke-width: 1.4;
    transition: stroke 0.15s ease;
  }

  .topology__switch:hover .topology__switch-core {
    stroke: var(--sw-accent-bright);
  }

  .topology__switch--pending .topology__switch-core {
    stroke: var(--sw-warning);
  }

  .topology__switch--noconfig .topology__switch-core {
    stroke: rgb(var(--sw-danger-rgb) / 0.9);
    stroke-dasharray: 5 3;
  }

  .topology__switch--maintenance .topology__switch-core,
  .topology__key-maintenance {
    stroke: var(--sw-warning);
    stroke-width: 2;
    stroke-dasharray: 6 3;
  }

  .topology__key-maintenance {
    fill: var(--sw-warning-dim);
  }

  .topology__maint rect {
    fill: var(--sw-warning);
    stroke: rgb(var(--sw-navy-rgb));
    stroke-width: 2;
  }

  .topology__badge circle {
    stroke: rgb(var(--sw-navy-rgb));
    stroke-width: 2;
  }

  .topology__maint text {
    fill: rgb(var(--sw-navy-rgb));
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.04em;
    dominant-baseline: middle;
    pointer-events: none;
  }

  .topology__badge--warning circle {
    fill: var(--sw-warning);
  }

  .topology__badge--danger circle {
    fill: var(--sw-danger);
  }

  .topology__badge text {
    fill: rgb(var(--sw-navy-rgb));
    font-size: 11px;
    font-weight: 800;
    dominant-baseline: middle;
    pointer-events: none;
  }

  .topology__switch-name,
  .topology__server-name {
    fill: var(--sw-text-primary);
    text-anchor: middle;
    font-size: 12px;
    font-weight: 600;
    pointer-events: none;
  }

  .topology__switch-name tspan:last-child,
  .topology__server-name tspan:last-child {
    fill: var(--sw-text-muted);
    font-size: 10px;
    font-weight: 500;
  }

  .topology__server-core {
    fill: rgb(var(--sw-navy-rgb) / 0.92);
    stroke: var(--sw-border-default);
    stroke-width: 1.2;
    transition: stroke 0.15s ease;
  }

  .topology__server:hover .topology__server-core {
    stroke: var(--sw-accent);
  }

  .pill--up {
    color: var(--sw-success);
  }

  .pill--down {
    color: var(--sw-danger);
  }

  .pill--miscabled {
    color: var(--sw-warning);
  }

  /* Focus: what is not part of it steps back, the target itself stands out */
  .topology__dim {
    opacity: 0.16;
    transition: opacity 0.15s ease;
  }

  .topology__primary .topology__link,
  .topology__primary .topology__ov-link {
    stroke-width: 4;
    filter: drop-shadow(0 0 4px rgb(var(--sw-accent-rgb) / 0.8));
  }

  .topology__primary .topology__switch-core,
  .topology__primary .topology__server-core {
    stroke-width: 3;
    filter: drop-shadow(0 0 6px rgb(var(--sw-accent-rgb) / 0.7));
  }

  .topology__pin {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    border: 1px solid var(--sw-accent-dim);
    border-radius: var(--sw-radius-md);
    background: var(--sw-accent-glow);
    font-size: 13px;
    color: var(--sw-text-secondary);
  }

  .topology__pin-label {
    overflow-wrap: anywhere;
  }

  .topology__pin-label strong {
    color: var(--sw-text-primary);
    font-family: var(--sw-font-mono);
    font-weight: 600;
  }

  .topology__pin .btn {
    margin-left: auto;
  }

  .topology__colorby {
    margin-left: auto;
  }

  /* Vendor colours: kept apart from the status colours (green, red, amber) */
  .topology__vendor--nokia { --vendor: #60a5fa; }
  .topology__vendor--cisco-nxos { --vendor: #2dd4bf; }
  .topology__vendor--cisco-iosxr { --vendor: #fdba74; }
  .topology__vendor--juniper { --vendor: #a78bfa; }
  .topology__vendor--arista { --vendor: #f472b6; }
  .topology__vendor--other { --vendor: #94a3b8; }

  .topology__vendor .topology__switch-core {
    stroke: var(--vendor);
    stroke-width: 2;
    fill: color-mix(in srgb, var(--vendor) 14%, rgb(var(--sw-navy-rgb) / 0.92));
  }

  .topology__switch.topology__vendor:hover .topology__switch-core {
    stroke: var(--vendor);
    fill: color-mix(in srgb, var(--vendor) 24%, rgb(var(--sw-navy-rgb) / 0.92));
  }

  .topology__switch.topology__vendor .topology__switch-name tspan:last-child {
    fill: var(--vendor);
  }

  .topology__select {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
    font-size: 12px;
    color: var(--sw-text-muted);
  }

  .topology__select select {
    min-width: 220px;
    padding: 4px 8px;
    font-size: 12px;
    color: var(--sw-text-primary);
    background: var(--sw-bg-input);
    border: 1px solid var(--sw-border-default);
    border-radius: var(--sw-radius-sm);
  }

  .topology__select select:focus-visible {
    outline: 2px solid var(--sw-accent);
    outline-offset: 1px;
  }

  /* Overlay: the underlay steps back, what is selected stands out by status */
  .topology__svg--overlay .topology__link {
    stroke: rgb(var(--sw-line-rgb) / 0.12);
    stroke-width: 1.2;
    stroke-dasharray: none;
  }

  .topology__svg--overlay .topology__link-link:hover .topology__link {
    stroke: rgb(var(--sw-line-rgb) / 0.35);
    stroke-width: 1.6;
  }

  .topology__ov-link {
    stroke-width: 2;
    transition: stroke 0.15s ease, opacity 0.15s ease;
  }

  .topology__ov--up .topology__ov-link {
    stroke: rgb(var(--sw-success-rgb) / 0.85);
  }

  .topology__ov--down .topology__ov-link {
    stroke: rgb(var(--sw-danger-rgb) / 0.9);
    stroke-dasharray: 6 4;
  }

  .topology__ov--unknown .topology__ov-link {
    stroke: rgb(var(--sw-accent-rgb) / 0.55);
    stroke-width: 1.6;
  }

  .topology__ov--none .topology__ov-link {
    stroke: rgb(var(--sw-line-rgb) / 0.10);
    stroke-width: 1.2;
    stroke-dasharray: 5 4;
  }

  .topology__switch.topology__ov--up .topology__switch-core,
  .topology__server.topology__ov--up .topology__server-core {
    stroke: var(--sw-success);
    stroke-width: 2;
    fill: rgb(var(--sw-success-rgb) / 0.10);
  }

  .topology__switch.topology__ov--down .topology__switch-core,
  .topology__server.topology__ov--down .topology__server-core {
    stroke: var(--sw-danger);
    stroke-width: 2;
    fill: rgb(var(--sw-danger-rgb) / 0.12);
  }

  .topology__switch.topology__ov--unknown .topology__switch-core,
  .topology__server.topology__ov--unknown .topology__server-core {
    stroke: var(--sw-accent);
    stroke-dasharray: 4 3;
  }

  .topology__switch.topology__ov--none,
  .topology__server.topology__ov--none {
    opacity: 0.4;
  }

  .topology__switch.topology__ov--none .topology__switch-core,
  .topology__server.topology__ov--none .topology__server-core {
    stroke: var(--sw-border-default);
  }

  .topology__switch.topology__ov--none:hover,
  .topology__server.topology__ov--none:hover {
    opacity: 0.75;
  }

  .topology__legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 12px;
    color: var(--sw-text-secondary);
  }

  .topology__legend li {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .topology__legend .topology__legend-note {
    color: var(--sw-text-muted);
  }

  .topology__key {
    width: 28px;
    height: 14px;
    flex: none;
    overflow: visible;
  }

  .topology__key .topology__switch-core {
    stroke-width: 1.4;
  }

  .topology__key-pending {
    stroke: var(--sw-warning);
  }

  .topology__key-noconfig {
    stroke: rgb(var(--sw-danger-rgb) / 0.9);
    stroke-dasharray: 5 3;
  }

  .topology__key-ov {
    fill: rgb(var(--sw-navy-rgb) / 0.92);
    stroke-width: 1.6;
  }

  .topology__key-ov--up {
    stroke: var(--sw-success);
    fill: rgb(var(--sw-success-rgb) / 0.10);
  }

  .topology__key-ov--down {
    stroke: var(--sw-danger);
    fill: rgb(var(--sw-danger-rgb) / 0.12);
  }

  .topology__key-ov--unknown {
    stroke: var(--sw-accent);
    stroke-dasharray: 4 3;
  }

  .topology__key-ov--none {
    stroke: var(--sw-border-default);
    opacity: 0.4;
  }

  .topology__note {
    margin: 0;
    font-size: 12px;
    color: var(--sw-text-muted);
  }

  .topology__note--warning {
    color: var(--sw-warning);
  }
</style>
