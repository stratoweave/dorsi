import { arrayAt, at, booleanAt, numberAt, stringAt } from '$lib/core/util/json';
import { getFabricLinkRouteId } from '$lib/modules/ip-fabric-link/model';
import { getFabricServerRouteId } from '$lib/modules/ip-fabric-server/model';
import { buildEvents, type FabricEvent } from '$lib/core/topology/events';

/** What the Fabric Topology shows: the map of the switches, links and eBGP sessions, the map of the EVPN-VXLAN networks and VRFs on them, or the links as tables. */
export type TopologyView = 'underlay' | 'overlay' | 'table';

export type SwitchRole = 'super-spine' | 'spine' | 'leaf';
export type LinkStatus = 'up' | 'down' | 'unknown';
/** Whether the cable joins the ports the link describes, from LLDP; '' when not reported. */
export type CablingStatus = 'ok' | 'mismatch' | 'no-neighbor' | 'unknown' | '';

export const TOPOLOGY_SWITCH_WIDTH = 132;
export const TOPOLOGY_SWITCH_HEIGHT = 46;
export const TOPOLOGY_SERVER_WIDTH = 124;
export const TOPOLOGY_SERVER_HEIGHT = 34;
export const TOPOLOGY_LABEL_HEIGHT = 16;

const SLOT_WIDTH = 176;
const TIER_GAP = 150;
/** Each switch above a tier past the second adds this much room between the two tiers, since each of its lines brings a port label at both ends; at most TIER_GAP_MAX_EXTRA. */
const TIER_GAP_PER_UPPER_SWITCH = 20;
const TIER_GAP_MAX_EXTRA = 80;
const MARGIN_LEFT = 120;
const MARGIN_RIGHT = 40;
const MARGIN_TOP = 40;
const MARGIN_BOTTOM = 40;
const SERVER_SLOT_WIDTH = 132;
/** A port label sits at least this far from its node, and moves along its line in these steps until it does not overlap another label. */
const PORT_LABEL_MIN_DISTANCE = 18;
const PORT_LABEL_STEP = 4;

/** Top to bottom. */
const SWITCH_TIERS: { role: SwitchRole; label: string }[] = [
  { role: 'super-spine', label: 'Super-spine' },
  { role: 'spine', label: 'Spine' },
  { role: 'leaf', label: 'Leaf' }
];

/** Whether DORSI undid the last change made to a switch outside it. */
export type ConfigDriftStatus = 'restoring' | 'restored' | 'not-restored' | '';

/** Changes to the configuration of a switch that DORSI did not make, found since DORSI started. */
export interface ConfigDrift {
  count: number;
  /** When the last change was found, such as 2026-12-11T12:00:00Z. */
  lastDetected: string;
  /** What the last change did, one path and new value per entry. */
  lastChange: string[];
  status: ConfigDriftStatus;
}

export type ConfigApplyStatus = 'applied' | 'pending' | 'not-applied';

/** Whether a switch has taken the configuration DORSI sent it. */
export interface ConfigApply {
  status: ConfigApplyStatus;
  /** Since when configuration waits, such as 2026-12-11T12:00:00Z; empty when applied. */
  pendingSince: string;
  /** How many configurations wait to be sent. */
  queued: number;
}

export interface TopologySwitch {
  name: string;
  id: number | null;
  role: SwitchRole;
  type: string;
  pod: string;
  plane: string;
  /** Whether the switch is drained for planned work: its problems are expected. */
  maintenance: boolean;
  x: number;
  y: number;
  configDrift: ConfigDrift | null;
  configApply: ConfigApply | null;
}

export interface TopologyPortLabel {
  text: string;
  x: number;
  y: number;
  width: number;
}

export interface TopologyLink {
  id: string;
  routeId: string;
  lowerSwitch: string;
  lowerPort: string;
  upperSwitch: string;
  upperPort: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  lowerLabel: TopologyPortLabel;
  upperLabel: TopologyPortLabel;
  /** The oper-state of the interfaces on the link. */
  linkStatus: LinkStatus;
  /** The state of the eBGP session on the link. */
  bgpStatus: LinkStatus;
  /** How long the session has been down without a break; null when it is not down or not reported. */
  bgpDownSeconds: number | null;
  /** How many times the interfaces or the session changed since DORSI started. */
  changes: number;
  /** When they last changed, such as 2026-12-11T12:00:00Z; '' before the first change. */
  lastChange: string;
  /** Down if either is down, up only when both are up. */
  status: LinkStatus;
  cablingStatus: CablingStatus;
  /** What each end sees over LLDP. */
  lowerNeighbor: LldpNeighbor | null;
  upperNeighbor: LldpNeighbor | null;
}

export interface LldpNeighbor {
  device: string;
  interface: string;
}

export interface TopologyServerLink {
  id: string;
  switchName: string;
  switchPort: string;
  serverPort: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  switchLabel: TopologyPortLabel;
  serverLabel: TopologyPortLabel;
  /** The oper-state of the leaf port. */
  linkStatus: LinkStatus;
  /** '' when the server sends no LLDP. */
  cablingStatus: CablingStatus;
  /** What the leaf port sees over LLDP. */
  neighbor: LldpNeighbor | null;
}

/** A network a server is in, with the VLAN it is tagged with on the server ports. */
export interface ServerAttachment {
  tenant: string;
  network: string;
  /** null when untagged. */
  vlan: number | null;
  ipv4: string;
}

export interface TopologyServer {
  name: string;
  routeId: string;
  profile: string;
  attachments: ServerAttachment[];
  x: number;
  y: number;
  links: TopologyServerLink[];
}

/**
 * A part of the EVPN-VXLAN overlay on one leaf: a network (MAC-VRF) or VRF
 * (IP-VRF) with its EVPN instance, or the LAG of a server with its ethernet
 * segment.
 */
export interface OverlayPlacement {
  kind: 'network' | 'vrf' | 'lag';
  /** The tenant of a network or VRF, the server of a LAG. */
  owner: string;
  /** The network or VRF, the LAG (such as lag1). */
  name: string;
  switchName: string;
  operStatus: LinkStatus;
  /** The EVPN instance of a network or VRF, the ethernet segment of a LAG ('' when it has none). */
  evpnStatus: LinkStatus | '';
}

/** A network (MAC-VRF) of a tenant, as configured. */
export interface OverlayNetwork {
  tenant: string;
  name: string;
  vni: number | null;
  /** The VRF that routes it, '' for a bridged-only network. */
  vrf: string;
  gateway: string;
}

/** A VRF (IP-VRF) of a tenant, as configured. */
export interface OverlayVrf {
  tenant: string;
  name: string;
  vni: number | null;
}

export interface TopologyTier {
  label: string;
  y: number;
}

export interface TopologyGraph {
  fabric: string;
  width: number;
  height: number;
  tiers: TopologyTier[];
  switches: TopologySwitch[];
  links: TopologyLink[];
  servers: TopologyServer[];
  overlay: OverlayPlacement[];
  networks: OverlayNetwork[];
  vrfs: OverlayVrf[];
  /** What changed in the state of the fabric since DORSI started, oldest first. */
  events: FabricEvent[];
  /** Problems that keep part of the fabric off the map, such as a link to a switch that does not exist. */
  warnings: string[];
}

export interface FabricPayload {
  'ip-fabric:ip-fabric'?: {
    fabric?: unknown[];
  };
}

function compareNames(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true });
}

function toStatus(value: string): LinkStatus {
  return value === 'up' || value === 'down' ? value : 'unknown';
}

/** The status of a link as one: down if the interfaces or the session are down, up only when both are up. */
export function combineStatus(linkStatus: LinkStatus, bgpStatus: LinkStatus): LinkStatus {
  if (linkStatus === 'down' || bgpStatus === 'down') return 'down';
  if (linkStatus === 'up' && bgpStatus === 'up') return 'up';
  return 'unknown';
}

function toCablingStatus(value: string): CablingStatus {
  return value === 'ok' || value === 'mismatch' || value === 'no-neighbor' || value === 'unknown' ? value : '';
}

function toNeighbor(value: unknown): LldpNeighbor | null {
  const device = stringAt(value, 'device');
  const iface = stringAt(value, 'interface');
  return device || iface ? { device, interface: iface } : null;
}

function isSwitchRole(value: string): value is SwitchRole {
  return value === 'super-spine' || value === 'spine' || value === 'leaf';
}

/** `ethernet-1/49` (SR Linux) becomes `e1/49` and `Ethernet50` (EOS) `Et50`, as EOS itself shortens it, so that labels fit next to the line. */
function shortPort(port: string): string {
  return port.replace(/^ethernet-/, 'e').replace(/^Ethernet(?=\d)/, 'Et');
}

function portLabel(port: string, x: number, y: number): TopologyPortLabel {
  const text = shortPort(port);
  return { text, x, y, width: Math.max(28, text.length * 6.6 + 12) };
}

/** The point of the line from (x1, y1) to (x2, y2) that is `dy` below or above its start. */
function alongY(x1: number, y1: number, x2: number, y2: number, dy: number): { x: number; y: number } {
  const span = Math.abs(y2 - y1) || 1;
  const t = Math.min(0.5, dy / span);
  return { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t };
}

/** Puts the port labels on their lines, each as close to its node as it can be without covering another label. */
class LabelPlacer {
  private placed: TopologyPortLabel[] = [];

  /** How much `label` covers the labels placed so far, as an area; 0 when it is clear of them. */
  private overlap(label: TopologyPortLabel): number {
    let area = 0;
    for (const other of this.placed) {
      const w = (other.width + label.width) / 2 + 2 - Math.abs(other.x - label.x);
      const h = TOPOLOGY_LABEL_HEIGHT + 2 - Math.abs(other.y - label.y);
      if (w > 0 && h > 0) area += w * h;
    }
    return area;
  }

  /** The label of `port`, on the line that starts at the node end (x1, y1) and runs to (x2, y2): the nearest clear spot up to half way, or else the one that covers the least. */
  place(port: string, x1: number, y1: number, x2: number, y2: number): TopologyPortLabel {
    const halfway = Math.abs(y2 - y1) / 2 - TOPOLOGY_LABEL_HEIGHT / 2;
    let best: { label: TopologyPortLabel; overlap: number } | null = null;
    for (let distance = PORT_LABEL_MIN_DISTANCE; distance <= Math.max(PORT_LABEL_MIN_DISTANCE, halfway); distance += PORT_LABEL_STEP) {
      const at = alongY(x1, y1, x2, y2, distance);
      const label = portLabel(port, at.x, at.y);
      const overlap = this.overlap(label);
      if (best === null || overlap < best.overlap) best = { label, overlap };
      if (overlap === 0) break;
    }
    this.placed.push(best!.label);
    return best!.label;
  }
}

interface Endpoint {
  linkId: string;
  peerX: number;
}

/**
 * Spread the ends of the lines along the edge of a node, ordered by where the
 * other end is, so that the lines do not cross each other needlessly.
 */
interface EdgePoint {
  x: number;
  index: number;
}

function spreadAlongEdge(nodeX: number, width: number, endpoints: Endpoint[]): Map<string, EdgePoint> {
  const sorted = [...endpoints].sort((a, b) => a.peerX - b.peerX);
  const out = new Map<string, EdgePoint>();
  sorted.forEach((endpoint, index) => {
    out.set(endpoint.linkId, { x: nodeX - width / 2 + ((index + 1) * width) / (sorted.length + 1), index });
  });
  return out;
}

function sortSwitches(role: SwitchRole, list: TopologySwitch[]): TopologySwitch[] {
  return [...list].sort((a, b) => {
    if (role === 'super-spine') {
      return compareNames(a.plane, b.plane) || compareNames(a.name, b.name);
    }
    if (role === 'spine') {
      return compareNames(a.pod, b.pod) || compareNames(a.plane, b.plane) || compareNames(a.name, b.name);
    }
    return compareNames(a.pod, b.pod) || compareNames(a.name, b.name);
  });
}

function toConfigDrift(raw: unknown): ConfigDrift | null {
  const count = numberAt(raw, 'count');
  if (count === null || count === 0) return null;
  const status = stringAt(raw, 'status');
  return {
    count,
    lastDetected: stringAt(raw, 'last-detected'),
    lastChange: arrayAt(raw, 'last-change').map((change) => String(change)),
    status: status === 'restoring' || status === 'restored' || status === 'not-restored' ? status : ''
  };
}

function toConfigApply(raw: unknown): ConfigApply | null {
  const status = stringAt(raw, 'status');
  if (status !== 'applied' && status !== 'pending' && status !== 'not-applied') return null;
  return { status, pendingSince: stringAt(raw, 'pending-since'), queued: numberAt(raw, 'queued') ?? 0 };
}

/** The map of one fabric: its switches in tiers, the links between them and the servers below the leaves. */
export function buildFabricGraph(fabricApi: unknown): TopologyGraph {
  const fabric = stringAt(fabricApi, 'name');
  const warnings: string[] = [];

  const byRole = new Map<SwitchRole, TopologySwitch[]>();
  const switches = new Map<string, TopologySwitch>();
  for (const entry of arrayAt(fabricApi, 'switch')) {
    const name = stringAt(entry, 'name').trim();
    const role = stringAt(entry, 'role');
    if (!name) continue;
    if (!isSwitchRole(role)) {
      warnings.push(`Switch ${name} has no known role, so it is not on the map.`);
      continue;
    }
    const node: TopologySwitch = {
      name,
      id: numberAt(entry, 'id'),
      role,
      type: stringAt(entry, 'type'),
      pod: stringAt(entry, 'pod') || 'pod-1',
      plane: stringAt(entry, 'plane') || 'plane-1',
      maintenance: booleanAt(entry, 'maintenance'),
      x: 0,
      y: 0,
      configDrift: toConfigDrift(at(entry, 'state', 'config-drift')),
      configApply: toConfigApply(at(entry, 'state', 'config-apply'))
    };
    switches.set(name, node);
    byRole.set(role, [...(byRole.get(role) ?? []), node]);
  }

  // The tiers that exist, top to bottom
  const presentTiers = SWITCH_TIERS.filter((tier) => (byRole.get(tier.role) ?? []).length > 0);
  const serverEntries = arrayAt(fabricApi, 'server');
  const hasServers = serverEntries.length > 0 && presentTiers.some((tier) => tier.role === 'leaf');

  const widest = Math.max(1, ...presentTiers.map((tier) => byRole.get(tier.role)!.length));
  const width = MARGIN_LEFT + widest * SLOT_WIDTH + MARGIN_RIGHT;
  const centerX = MARGIN_LEFT + (width - MARGIN_LEFT - MARGIN_RIGHT) / 2;

  const tiers: TopologyTier[] = [];
  const labels = new LabelPlacer();
  let y = MARGIN_TOP + TOPOLOGY_SWITCH_HEIGHT / 2;
  presentTiers.forEach((tier, index) => {
    if (index > 0) {
      const above = byRole.get(presentTiers[index - 1].role)!.length;
      y += TIER_GAP + Math.min(TIER_GAP_MAX_EXTRA, TIER_GAP_PER_UPPER_SWITCH * Math.max(0, above - 2));
    }
    tiers.push({ label: tier.label, y });
    const row = sortSwitches(tier.role, byRole.get(tier.role)!);
    row.forEach((node, position) => {
      node.y = y;
      node.x = centerX - ((row.length - 1) * SLOT_WIDTH) / 2 + position * SLOT_WIDTH;
    });
  });

  const serverY = y + TIER_GAP;
  if (hasServers) {
    tiers.push({ label: 'Servers', y: serverY });
  }

  // Both ends of every line, so that they can be spread along the nodes
  interface RawLink {
    id: string;
    routeId: string;
    lower: TopologySwitch;
    lowerPort: string;
    upper: TopologySwitch;
    upperPort: string;
    linkStatus: LinkStatus;
    bgpStatus: LinkStatus;
    bgpDownSeconds: number | null;
    changes: number;
    lastChange: string;
    cablingStatus: CablingStatus;
    lowerNeighbor: LldpNeighbor | null;
    upperNeighbor: LldpNeighbor | null;
  }
  const rawLinks: RawLink[] = [];
  for (const entry of arrayAt(fabricApi, 'fabric-link')) {
    const lowerName = stringAt(entry, 'lower-switch');
    const upperName = stringAt(entry, 'upper-switch');
    const lowerPort = stringAt(entry, 'lower-port');
    const upperPort = stringAt(entry, 'upper-port');
    const lower = switches.get(lowerName);
    const upper = switches.get(upperName);
    if (!lower || !upper) {
      warnings.push(`The link ${lowerName} ${lowerPort} ↔ ${upperName} ${upperPort} joins a switch that is not on the map.`);
      continue;
    }
    const routeId = getFabricLinkRouteId({ fabric, lowerSwitch: lowerName, lowerPort, upperSwitch: upperName, upperPort });
    rawLinks.push({
      id: routeId,
      routeId,
      lower,
      lowerPort,
      upper,
      upperPort,
      linkStatus: toStatus(stringAt(entry, 'state', 'link-status')),
      bgpStatus: toStatus(stringAt(entry, 'state', 'bgp-status')),
      bgpDownSeconds: numberAt(entry, 'state', 'bgp-down-seconds'),
      changes: numberAt(entry, 'state', 'changes') ?? 0,
      lastChange: stringAt(entry, 'state', 'last-change'),
      cablingStatus: toCablingStatus(stringAt(entry, 'state', 'cabling-status')),
      lowerNeighbor: toNeighbor(at(entry, 'state', 'lower-neighbor')),
      upperNeighbor: toNeighbor(at(entry, 'state', 'upper-neighbor'))
    });
  }

  interface RawServerLink {
    id: string;
    server: string;
    leaf: TopologySwitch;
    switchPort: string;
    serverPort: string;
    linkStatus: LinkStatus;
    cablingStatus: CablingStatus;
    neighbor: LldpNeighbor | null;
  }
  const rawServers: { name: string; profile: string; attachments: ServerAttachment[]; links: RawServerLink[] }[] = [];
  if (hasServers) {
    for (const entry of serverEntries) {
      const name = stringAt(entry, 'name');
      if (!name) continue;
      const links: RawServerLink[] = [];
      for (const link of arrayAt(entry, 'connectivity', 'link')) {
        const switchName = stringAt(link, 'switch');
        const leaf = switches.get(switchName);
        const switchPort = stringAt(link, 'switch-port');
        const serverPort = stringAt(link, 'server-port');
        if (!leaf) {
          warnings.push(`Server ${name} is linked to ${switchName}, which is not on the map.`);
          continue;
        }
        links.push({
          id: `${name},${switchName},${switchPort}`,
          server: name,
          leaf,
          switchPort,
          serverPort,
          linkStatus: toStatus(stringAt(link, 'state', 'link-status')),
          cablingStatus: toCablingStatus(stringAt(link, 'state', 'cabling-status')),
          neighbor: toNeighbor(at(link, 'state', 'neighbor'))
        });
      }
      const attachments = arrayAt(entry, 'attachment').map((attachment) => ({
        tenant: stringAt(attachment, 'tenant'),
        network: stringAt(attachment, 'network'),
        vlan: numberAt(attachment, 'vlan'),
        ipv4: stringAt(attachment, 'ipv4-address')
      }));
      rawServers.push({ name, profile: stringAt(entry, 'connectivity', 'profile') || 'dual-homed', attachments, links });
    }
  }

  // Servers below the leaves they connect to, kept apart from each other
  const servers: TopologyServer[] = rawServers
    .map((server) => {
      const xs = server.links.map((link) => link.leaf.x);
      const x = xs.length > 0 ? xs.reduce((sum, value) => sum + value, 0) / xs.length : centerX;
      return { server, x };
    })
    .sort((a, b) => a.x - b.x || compareNames(a.server.name, b.server.name))
    .reduce<{ server: (typeof rawServers)[number]; x: number }[]>((placed, item) => {
      const previous = placed[placed.length - 1];
      placed.push({ server: item.server, x: previous ? Math.max(item.x, previous.x + SERVER_SLOT_WIDTH) : item.x });
      return placed;
    }, [])
    .map(({ server, x }) => ({
      name: server.name,
      routeId: getFabricServerRouteId({ fabric, name: server.name }),
      profile: server.profile,
      attachments: server.attachments,
      x,
      y: serverY,
      links: [] as TopologyServerLink[]
    }));
  const serverByName = new Map(servers.map((server) => [server.name, server]));

  // Where each line meets each node
  const upEnds = new Map<string, Endpoint[]>();
  const downEnds = new Map<string, Endpoint[]>();
  const push = (map: Map<string, Endpoint[]>, node: string, endpoint: Endpoint) => {
    map.set(node, [...(map.get(node) ?? []), endpoint]);
  };
  for (const link of rawLinks) {
    push(upEnds, link.lower.name, { linkId: link.id, peerX: link.upper.x });
    push(downEnds, link.upper.name, { linkId: link.id, peerX: link.lower.x });
  }
  for (const server of rawServers) {
    const placed = serverByName.get(server.name);
    for (const link of server.links) {
      push(downEnds, link.leaf.name, { linkId: link.id, peerX: placed?.x ?? link.leaf.x });
    }
  }

  const upX = new Map<string, EdgePoint>();
  const downX = new Map<string, EdgePoint>();
  const serverX = new Map<string, EdgePoint>();
  for (const [name, ends] of upEnds) {
    for (const [id, point] of spreadAlongEdge(switches.get(name)!.x, TOPOLOGY_SWITCH_WIDTH, ends)) upX.set(`${name}|${id}`, point);
  }
  for (const [name, ends] of downEnds) {
    for (const [id, point] of spreadAlongEdge(switches.get(name)!.x, TOPOLOGY_SWITCH_WIDTH, ends)) downX.set(`${name}|${id}`, point);
  }
  for (const server of rawServers) {
    const placed = serverByName.get(server.name)!;
    const ends = server.links.map((link) => ({ linkId: link.id, peerX: link.leaf.x }));
    for (const [id, point] of spreadAlongEdge(placed.x, TOPOLOGY_SERVER_WIDTH, ends)) serverX.set(`${server.name}|${id}`, point);
  }

  const halfSwitch = TOPOLOGY_SWITCH_HEIGHT / 2;
  const links: TopologyLink[] = rawLinks.map((link) => {
    // The lower switch is drawn below the upper one: the line leaves the top of the lower and the bottom of the upper
    const lowerEnd = upX.get(`${link.lower.name}|${link.id}`);
    const upperEnd = downX.get(`${link.upper.name}|${link.id}`);
    const x1 = lowerEnd?.x ?? link.lower.x;
    const y1 = link.lower.y - halfSwitch;
    const x2 = upperEnd?.x ?? link.upper.x;
    const y2 = link.upper.y + halfSwitch;
    return {
      id: link.id,
      routeId: link.routeId,
      lowerSwitch: link.lower.name,
      lowerPort: link.lowerPort,
      upperSwitch: link.upper.name,
      upperPort: link.upperPort,
      x1,
      y1,
      x2,
      y2,
      lowerLabel: labels.place(link.lowerPort, x1, y1, x2, y2),
      upperLabel: labels.place(link.upperPort, x2, y2, x1, y1),
      linkStatus: link.linkStatus,
      bgpStatus: link.bgpStatus,
      bgpDownSeconds: link.bgpDownSeconds,
      changes: link.changes,
      lastChange: link.lastChange,
      status: combineStatus(link.linkStatus, link.bgpStatus),
      cablingStatus: link.cablingStatus,
      lowerNeighbor: link.lowerNeighbor,
      upperNeighbor: link.upperNeighbor
    };
  });

  for (const server of rawServers) {
    const placed = serverByName.get(server.name)!;
    for (const link of server.links) {
      const serverEnd = serverX.get(`${server.name}|${link.id}`);
      const leafEnd = downX.get(`${link.leaf.name}|${link.id}`);
      const x1 = serverEnd?.x ?? placed.x;
      const y1 = placed.y - TOPOLOGY_SERVER_HEIGHT / 2;
      const x2 = leafEnd?.x ?? link.leaf.x;
      const y2 = link.leaf.y + halfSwitch;
      placed.links.push({
        id: link.id,
        switchName: link.leaf.name,
        switchPort: link.switchPort,
        serverPort: link.serverPort,
        x1,
        y1,
        x2,
        y2,
        serverLabel: labels.place(link.serverPort, x1, y1, x2, y2),
        switchLabel: labels.place(link.switchPort, x2, y2, x1, y1),
        linkStatus: link.linkStatus,
        cablingStatus: link.cablingStatus,
        neighbor: link.neighbor
      });
    }
  }

  const rightmostServer = servers.reduce((max, server) => Math.max(max, server.x + TOPOLOGY_SERVER_WIDTH / 2), 0);
  const lastTierY = tiers.length > 0 ? tiers[tiers.length - 1].y : MARGIN_TOP;
  return {
    fabric,
    width: Math.max(width, rightmostServer + MARGIN_RIGHT),
    height: lastTierY + TOPOLOGY_SWITCH_HEIGHT / 2 + MARGIN_BOTTOM,
    tiers,
    switches: [...switches.values()],
    links,
    servers,
    overlay: buildOverlay(fabricApi),
    ...buildTenants(fabricApi),
    events: buildEvents(fabricApi),
    warnings
  };
}

/** The state of the overlay of a fabric, from the state of its networks, VRFs and servers. */
export function buildOverlay(fabricApi: unknown): OverlayPlacement[] {
  const out: OverlayPlacement[] = [];
  for (const tenant of arrayAt(fabricApi, 'tenant')) {
    const owner = stringAt(tenant, 'name');
    for (const [kind, list] of [['network', 'network'], ['vrf', 'vrf']] as const) {
      for (const entry of arrayAt(tenant, list)) {
        for (const placement of arrayAt(entry, 'state', 'placement')) {
          out.push({
            kind,
            owner,
            name: stringAt(entry, 'name'),
            switchName: stringAt(placement, 'switch'),
            operStatus: toStatus(stringAt(placement, 'oper-status')),
            evpnStatus: toStatus(stringAt(placement, 'evpn-status'))
          });
        }
      }
    }
  }
  for (const server of arrayAt(fabricApi, 'server')) {
    for (const lag of arrayAt(server, 'state', 'lag')) {
      const esStatus = stringAt(lag, 'es-status');
      out.push({
        kind: 'lag',
        owner: stringAt(server, 'name'),
        name: stringAt(lag, 'name'),
        switchName: stringAt(lag, 'switch'),
        operStatus: toStatus(stringAt(lag, 'oper-status')),
        evpnStatus: esStatus ? toStatus(esStatus) : ''
      });
    }
  }
  return out;
}

/** The networks and VRFs of the tenants of a fabric, sorted by tenant and name. */
export function buildTenants(fabricApi: unknown): { networks: OverlayNetwork[]; vrfs: OverlayVrf[] } {
  const networks: OverlayNetwork[] = [];
  const vrfs: OverlayVrf[] = [];
  for (const tenant of arrayAt(fabricApi, 'tenant')) {
    const owner = stringAt(tenant, 'name');
    for (const entry of arrayAt(tenant, 'network')) {
      networks.push({
        tenant: owner,
        name: stringAt(entry, 'name'),
        vni: numberAt(entry, 'vni'),
        vrf: stringAt(entry, 'vrf'),
        gateway: stringAt(entry, 'gateway')
      });
    }
    for (const entry of arrayAt(tenant, 'vrf')) {
      vrfs.push({ tenant: owner, name: stringAt(entry, 'name'), vni: numberAt(entry, 'vni') });
    }
  }
  const byOwner = (a: { tenant: string; name: string }, b: { tenant: string; name: string }) =>
    compareNames(a.tenant, b.tenant) || compareNames(a.name, b.name);
  return { networks: networks.sort(byOwner), vrfs: vrfs.sort(byOwner) };
}

/** One map for every fabric in the payload. */
export function buildTopologyGraphs(payload: FabricPayload | null | undefined): TopologyGraph[] {
  const fabrics = payload?.['ip-fabric:ip-fabric']?.fabric;
  if (!Array.isArray(fabrics)) return [];
  return fabrics
    .map((fabric) => buildFabricGraph(fabric))
    .filter((graph) => graph.fabric !== '')
    .sort((a, b) => compareNames(a.fabric, b.fabric));
}
