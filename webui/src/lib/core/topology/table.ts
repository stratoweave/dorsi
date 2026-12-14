import { placementTone } from '$lib/core/topology/overlay-view';
import { isExpected } from '$lib/core/topology/problems';

import type { CablingStatus, LinkStatus, LldpNeighbor, TopologyGraph } from '$lib/core/topology/model';

/** What an end sees over LLDP, and whether it is the other end of the link. */
export interface SeenNeighbor {
  text: string;
  expected: boolean;
}

export interface FabricLinkRow {
  id: string;
  /** The page of the link, for appHref. */
  href: string;
  lowerSwitch: string;
  lowerPort: string;
  upperSwitch: string;
  upperPort: string;
  linkStatus: LinkStatus;
  bgpStatus: LinkStatus;
  bgpDownSeconds: number | null;
  /** How often its interfaces or session changed since DORSI started, and when last. */
  changes: number;
  lastChange: string;
  cablingStatus: CablingStatus;
  lowerSees: SeenNeighbor | null;
  upperSees: SeenNeighbor | null;
  /** 0 when something is wrong, 1 when there is no state, 2 when all is well: the order of the rows by default. */
  rank: number;
}

export interface ServerLinkRow {
  id: string;
  /** The page of the server, for appHref. */
  href: string;
  server: string;
  serverPort: string;
  leaf: string;
  leafPort: string;
  linkStatus: LinkStatus;
  cablingStatus: CablingStatus;
  leafSees: SeenNeighbor | null;
  /** The networks of the server, with their VLANs. */
  networks: string;
  /** The LAG on this leaf with the state of it and its ethernet segment, '' without one. */
  lag: string;
  lagStatus: LinkStatus | '';
  rank: number;
}

/** `ethernet-1/49`, `eth1/49` and `Ethernet1/49` are the same port: vendors name it differently in LLDP than in their config. */
function portKey(port: string): string {
  return port.toLowerCase().replace(/^(ethernet|eth|et)-?/, '');
}

/**
 * What an end sees. The backend's cabling status decides when it has one: it
 * knows how each vendor names its ports. Otherwise the names are compared.
 */
function seen(neighbor: LldpNeighbor | null, device: string, port: string, cabling: CablingStatus): SeenNeighbor | null {
  if (!neighbor) return null;
  const expected =
    cabling === 'ok' ||
    isExpected({ device: neighbor.device, interface: portKey(neighbor.interface) }, device, portKey(port));
  return { text: [neighbor.device || '?', neighbor.interface || '?'].join(' '), expected };
}

function rankOf(bad: boolean, unknown: boolean): number {
  return bad ? 0 : unknown ? 1 : 2;
}

export function fabricLinkRows(graph: TopologyGraph): FabricLinkRow[] {
  return graph.links.map((link) => ({
    id: link.id,
    href: `/services/ip-fabric-link/${encodeURIComponent(link.routeId)}`,
    lowerSwitch: link.lowerSwitch,
    lowerPort: link.lowerPort,
    upperSwitch: link.upperSwitch,
    upperPort: link.upperPort,
    linkStatus: link.linkStatus,
    bgpStatus: link.bgpStatus,
    bgpDownSeconds: link.bgpDownSeconds,
    changes: link.changes,
    lastChange: link.lastChange,
    cablingStatus: link.cablingStatus,
    lowerSees: seen(link.lowerNeighbor, link.upperSwitch, link.upperPort, link.cablingStatus),
    upperSees: seen(link.upperNeighbor, link.lowerSwitch, link.lowerPort, link.cablingStatus),
    rank: rankOf(
      link.status === 'down' || link.cablingStatus === 'mismatch' || link.cablingStatus === 'no-neighbor',
      link.status === 'unknown'
    )
  }));
}

export function serverLinkRows(graph: TopologyGraph): ServerLinkRow[] {
  return graph.servers.flatMap((server) => {
    const networks = server.attachments
      .map((a) => `${a.tenant}/${a.network}${a.vlan === null ? '' : ` (${a.vlan})`}`)
      .join(', ');
    return server.links.map((link) => {
      const lag = graph.overlay.find((p) => p.kind === 'lag' && p.owner === server.name && p.switchName === link.switchName);
      const lagStatus = lag ? placementTone(lag) : '';
      return {
        id: link.id,
        href: `/services/ip-fabric-server/${encodeURIComponent(server.routeId)}`,
        server: server.name,
        serverPort: link.serverPort,
        leaf: link.switchName,
        leafPort: link.switchPort,
        linkStatus: link.linkStatus,
        cablingStatus: link.cablingStatus,
        leafSees: seen(link.neighbor, server.name, link.serverPort, link.cablingStatus),
        networks,
        lag: lag?.name ?? '',
        lagStatus,
        rank: rankOf(
          link.linkStatus === 'down' || link.cablingStatus === 'mismatch' || lagStatus === 'down',
          link.linkStatus === 'unknown'
        )
      };
    });
  });
}

export interface SortState<K extends string> {
  key: K;
  ascending: boolean;
}

const collator = new Intl.Collator(undefined, { numeric: true });

function isMissing(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
}

/**
 * The rows sorted by a column, ties broken by the default order (the worst
 * first, then by name). `columns` gives the value each column sorts by.
 */
export function sortRows<R extends { rank: number }, K extends string>(
  rows: R[],
  sort: SortState<K> | null,
  columns: Record<K, (row: R) => unknown>,
  byName: (row: R) => string
): R[] {
  const fallback = (a: R, b: R) => a.rank - b.rank || collator.compare(byName(a), byName(b));
  if (!sort) return [...rows].sort(fallback);
  const value = columns[sort.key];
  return [...rows].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    // Missing values stay last in both directions
    if (isMissing(va) !== isMissing(vb)) return isMissing(va) ? 1 : -1;
    const order = compareValues(va, vb);
    return (sort.ascending ? order : -order) || fallback(a, b);
  });
}

/** 45 s, 3 min, 2 h 5 min, 1 d 3 h. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const minutes = Math.floor(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} d ${hours % 24} h` : `${days} d`;
}

/** Whether a row has `query` in any of its texts, ignoring case. */
export function matchesQuery(texts: (string | null | undefined)[], query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return texts.some((text) => text?.toLowerCase().includes(needle));
}
