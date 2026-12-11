import type { LinkStatus, OverlayPlacement, TopologyGraph, TopologyServer } from '$lib/core/topology/model';

/** How a node or line looks in the overlay view: its status, or 'none' when it takes no part in what is selected. */
export type OverlayTone = LinkStatus | 'none';

/** What the overlay view shows: every network and VRF, or one of them. */
export type OverlaySelection =
  | { kind: 'all' }
  | { kind: 'network' | 'vrf'; tenant: string; name: string };

export interface OverlayNodeView {
  tone: OverlayTone;
  /** The second line of the node. */
  subtitle: string;
  /** The tooltip. */
  title: string;
}

export interface OverlayView {
  switches: Map<string, OverlayNodeView>;
  servers: Map<string, OverlayNodeView>;
  /** By server link id. */
  serverLinks: Map<string, OverlayTone>;
  /** Placements of what is selected, by tone. */
  counts: { up: number; down: number; unknown: number };
}

export interface OverlayOption {
  value: string;
  label: string;
}

export const OVERLAY_ALL = 'all';

export function selectionKey(selection: OverlaySelection): string {
  return selection.kind === 'all' ? OVERLAY_ALL : `${selection.kind}:${selection.tenant}/${selection.name}`;
}

/** The selection a key stands for, or all when the graph has no such network or VRF (any more). */
export function parseSelection(graph: TopologyGraph, key: string): OverlaySelection {
  const match = /^(network|vrf):([^/]*)\/(.*)$/.exec(key);
  if (!match) return { kind: 'all' };
  const [, kind, tenant, name] = match;
  const list = kind === 'network' ? graph.networks : graph.vrfs;
  return list.some((entry) => entry.tenant === tenant && entry.name === name)
    ? { kind: kind as 'network' | 'vrf', tenant, name }
    : { kind: 'all' };
}

function vniSuffix(vni: number | null): string {
  return vni === null ? '' : ` · VNI ${vni}`;
}

/** The choices of the overlay selector: all, then the networks, then the VRFs. */
export function overlayOptions(graph: TopologyGraph): { networks: OverlayOption[]; vrfs: OverlayOption[] } {
  return {
    networks: graph.networks.map((network) => ({
      value: selectionKey({ kind: 'network', tenant: network.tenant, name: network.name }),
      label: `${network.tenant} / ${network.name}${vniSuffix(network.vni)}`
    })),
    vrfs: graph.vrfs.map((vrf) => ({
      value: selectionKey({ kind: 'vrf', tenant: vrf.tenant, name: vrf.name }),
      label: `${vrf.tenant} / ${vrf.name}${vniSuffix(vrf.vni)}`
    }))
  };
}

/** Down if the interfaces or EVPN are down, up when the interfaces are up and EVPN is up or not reported. */
export function placementTone(placement: Pick<OverlayPlacement, 'operStatus' | 'evpnStatus'>): LinkStatus {
  if (placement.operStatus === 'down' || placement.evpnStatus === 'down') return 'down';
  if (placement.operStatus === 'up' && placement.evpnStatus !== 'unknown') return 'up';
  return 'unknown';
}

const TONE_ORDER: Record<OverlayTone, number> = { down: 0, unknown: 1, up: 2, none: 3 };

/** The worst of the tones, 'none' for none. */
function worst(tones: OverlayTone[]): OverlayTone {
  return tones.reduce<OverlayTone>((acc, tone) => (TONE_ORDER[tone] < TONE_ORDER[acc] ? tone : acc), 'none');
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function toneWord(tone: OverlayTone): string {
  return tone === 'unknown' ? 'no state' : tone;
}

function describePlacement(placement: OverlayPlacement): string {
  const what = placement.kind === 'vrf' ? `VRF ${placement.owner}/${placement.name}` : `${placement.owner}/${placement.name}`;
  const evpn = placement.evpnStatus ? `, EVPN ${toneWord(placement.evpnStatus)}` : '';
  return `${what}: interfaces ${toneWord(placement.operStatus)}${evpn}`;
}

function matches(selection: OverlaySelection, placement: OverlayPlacement): boolean {
  if (selection.kind === 'all') return placement.kind !== 'lag';
  return placement.kind === selection.kind && placement.owner === selection.tenant && placement.name === selection.name;
}

/** The networks of a server that the selection takes in. */
function selectedAttachments(graph: TopologyGraph, selection: OverlaySelection, server: TopologyServer) {
  if (selection.kind === 'all') return server.attachments;
  if (selection.kind === 'network') {
    return server.attachments.filter((a) => a.tenant === selection.tenant && a.network === selection.name);
  }
  const routed = new Set(
    graph.networks.filter((n) => n.tenant === selection.tenant && n.vrf === selection.name).map((n) => n.name)
  );
  return server.attachments.filter((a) => a.tenant === selection.tenant && routed.has(a.network));
}

/** How each switch, server and server link looks in the overlay view of `selection`. */
export function buildOverlayView(graph: TopologyGraph, selection: OverlaySelection): OverlayView {
  const switches = new Map<string, OverlayNodeView>();
  const servers = new Map<string, OverlayNodeView>();
  const serverLinks = new Map<string, OverlayTone>();
  const counts = { up: 0, down: 0, unknown: 0 };

  const selected = graph.overlay.filter((placement) => matches(selection, placement));
  for (const node of graph.switches) {
    const here = selected.filter((placement) => placement.switchName === node.name);
    if (here.length === 0) {
      switches.set(node.name, { tone: 'none', subtitle: node.role, title: `${node.name}: not part of it` });
      continue;
    }
    const tones = here.map(placementTone);
    for (const tone of tones) counts[tone] += 1;
    const tone = worst(tones);
    let subtitle: string;
    if (selection.kind === 'all') {
      const down = tones.filter((t) => t === 'down').length;
      const networks = here.filter((p) => p.kind === 'network').length;
      const vrfs = here.filter((p) => p.kind === 'vrf').length;
      subtitle = down > 0
        ? `${down} of ${here.length} down`
        : [networks ? plural(networks, 'network', 'networks') : '', vrfs ? plural(vrfs, 'VRF', 'VRFs') : '']
          .filter(Boolean)
          .join(' · ');
    } else {
      subtitle = `${selection.kind === 'vrf' ? 'VRF' : 'network'} ${toneWord(tone)}`;
    }
    switches.set(node.name, { tone, subtitle, title: [node.name, ...here.map(describePlacement)].join('\n') });
  }

  for (const server of graph.servers) {
    const attachments = selectedAttachments(graph, selection, server);
    if (attachments.length === 0) {
      servers.set(server.name, { tone: 'none', subtitle: server.profile, title: `${server.name}: not attached` });
      for (const link of server.links) serverLinks.set(link.id, 'none');
      continue;
    }
    // Each port towards a leaf: the LAG on that leaf when the server has one, otherwise the port itself
    const lags = graph.overlay.filter((p) => p.kind === 'lag' && p.owner === server.name);
    const linkTones = server.links.map((link) => {
      const lag = lags.find((p) => p.switchName === link.switchName);
      const tone: OverlayTone = lag ? placementTone(lag) : link.linkStatus;
      serverLinks.set(link.id, tone);
      return tone;
    });
    // The networks of the server on the leaves it is linked to (and the VRF, when one is selected):
    // a network that is down on its leaf cuts the server off as surely as a port that is down
    const leaves = new Set(server.links.map((link) => link.switchName));
    const reached = graph.overlay.filter(
      (p) =>
        leaves.has(p.switchName) &&
        ((p.kind === 'network' && attachments.some((a) => a.tenant === p.owner && a.network === p.name)) ||
          (selection.kind === 'vrf' && p.kind === 'vrf' && p.owner === selection.tenant && p.name === selection.name))
    );
    const subtitle = selection.kind === 'network'
      ? attachments.map((a) => (a.vlan === null ? 'untagged' : `VLAN ${a.vlan}`)).join(', ')
      : attachments.map((a) => a.network).join(', ');
    const lines = [
      server.name,
      ...attachments.map((a) => `${a.tenant}/${a.network}${a.vlan === null ? ' untagged' : ` VLAN ${a.vlan}`}${a.ipv4 ? ` ${a.ipv4}` : ''}`),
      ...lags.map((lag) => `${lag.name} on ${lag.switchName}: ${toneWord(lag.operStatus)}${lag.evpnStatus ? `, ethernet segment ${toneWord(lag.evpnStatus)}` : ''}`),
      ...reached.map((p) => `${describePlacement(p)} on ${p.switchName}`)
    ];
    const tones = [...linkTones, ...reached.map(placementTone)];
    servers.set(server.name, { tone: tones.length > 0 ? worst(tones) : 'unknown', subtitle, title: lines.join('\n') });
  }

  return { switches, servers, serverLinks, counts };
}
