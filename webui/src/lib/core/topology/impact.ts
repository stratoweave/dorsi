import type { OverlayPlacement, SwitchRole, TopologyGraph, TopologyLink, TopologyServer } from '$lib/core/topology/model';

/**
 * What the failures in a fabric take away: how many uplinks each switch
 * keeps, how many spines still carry traffic, which servers lost their
 * redundancy or their connection, and which networks are down where servers
 * use them. Computed from the live state of the links and the overlay only.
 */

/** none: everything has its redundancy; degraded: something lost redundancy; outage: a server or a switch is cut off. */
export type ImpactLevel = 'none' | 'degraded' | 'outage' | 'unknown';

/** A link carries traffic when its interfaces and its eBGP session are up and it is cabled as described. */
export function linkWorks(link: TopologyLink): boolean {
  return link.status === 'up' && link.cablingStatus !== 'mismatch';
}

/** The links of a switch towards the tier above it. */
export function uplinksOf(graph: TopologyGraph, name: string): TopologyLink[] {
  return graph.links.filter((link) => link.lowerSwitch === name);
}

/** The links of a switch towards the tier below it. */
export function downlinksOf(graph: TopologyGraph, name: string): TopologyLink[] {
  return graph.links.filter((link) => link.upperSwitch === name);
}

export interface SwitchCapacity {
  name: string;
  role: SwitchRole;
  total: number;
  working: number;
  unknown: number;
  /** The switches at the other end of the links that do not work. */
  lost: string[];
}

export interface TierCapacity {
  role: SwitchRole;
  label: string;
  total: number;
  /** The switches of the tier that carry traffic: at least one downlink works. */
  working: number;
  /** The switches of the tier that carry no traffic. */
  out: string[];
}

export type ServerReach = 'ok' | 'degraded' | 'cut-off' | 'unknown';

export interface ServerImpact {
  name: string;
  reach: ServerReach;
  /** The leaves the server still reaches the fabric through. */
  via: string[];
  /** The leaves it lost. */
  lost: string[];
  /** tenant/network (address) of the server, what is unreachable when it is cut off. */
  networks: string[];
  /** The networks of the server that are down on a leaf it reaches the fabric through. */
  networksDown: string[];
}

export interface FabricImpact {
  level: ImpactLevel;
  /** One line per thing that lost capacity or redundancy, the worst first. */
  lines: { level: ImpactLevel; text: string }[];
  tiers: TierCapacity[];
  /** Switches with uplinks, with how many of them work. */
  uplinks: SwitchCapacity[];
  servers: ServerImpact[];
}

const TIER_LABELS: Record<SwitchRole, string> = { 'super-spine': 'super-spines', spine: 'spines', leaf: 'leaves' };

function capacity(graph: TopologyGraph, name: string, role: SwitchRole, links: TopologyLink[], far: (link: TopologyLink) => string): SwitchCapacity {
  const known = links.filter((link) => link.status !== 'unknown');
  return {
    name,
    role,
    total: links.length,
    working: links.filter(linkWorks).length,
    unknown: links.length - known.length,
    lost: known.filter((link) => !linkWorks(link)).map(far)
  };
}

/** How many uplinks a switch keeps. */
export function uplinkCapacity(graph: TopologyGraph, name: string): SwitchCapacity | null {
  const node = graph.switches.find((candidate) => candidate.name === name);
  const links = uplinksOf(graph, name);
  if (!node || links.length === 0) return null;
  return capacity(graph, name, node.role, links, (link) => link.upperSwitch);
}

/** How many downlinks a switch keeps. */
export function downlinkCapacity(graph: TopologyGraph, name: string): SwitchCapacity | null {
  const node = graph.switches.find((candidate) => candidate.name === name);
  const links = downlinksOf(graph, name);
  if (!node || links.length === 0) return null;
  return capacity(graph, name, node.role, links, (link) => link.lowerSwitch);
}

function percent(part: number, whole: number): string {
  return `${Math.round((100 * part) / whole)}%`;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function serverImpact(graph: TopologyGraph, server: TopologyServer): ServerImpact {
  const known = server.links.filter((link) => link.linkStatus !== 'unknown');
  const works = (link: TopologyServer['links'][number]) => link.linkStatus === 'up' && link.cablingStatus !== 'mismatch';
  const via = [...new Set(server.links.filter(works).map((link) => link.switchName))];
  const lost = [...new Set(known.filter((link) => !works(link)).map((link) => link.switchName))].filter((leaf) => !via.includes(leaf));
  // A leaf with no working uplink cannot carry the server's traffic beyond itself
  const reachable = via.filter((leaf) => {
    const up = uplinkCapacity(graph, leaf);
    return !up || up.working > 0 || up.unknown === up.total;
  });
  const networks = server.attachments.map((attachment) => `${attachment.tenant}/${attachment.network}${attachment.ipv4 ? ` (${attachment.ipv4.split('/')[0]})` : ''}`);
  const networksDown = server.attachments
    .filter((attachment) => reachable.some((leaf) => graph.overlay.some((placement) =>
      placement.kind === 'network' && placement.owner === attachment.tenant && placement.name === attachment.network &&
      placement.switchName === leaf && (placement.operStatus === 'down' || placement.evpnStatus === 'down'))))
    .map((attachment) => `${attachment.tenant}/${attachment.network}`);
  let reach: ServerReach;
  if (known.length === 0) reach = 'unknown';
  else if (reachable.length === 0) reach = 'cut-off';
  else if (reachable.length < server.links.length && server.links.length > 1) reach = 'degraded';
  else reach = 'ok';
  return { name: server.name, reach, via: reachable, lost: [...lost, ...via.filter((leaf) => !reachable.includes(leaf))], networks, networksDown };
}

const LEVEL_ORDER: Record<ImpactLevel, number> = { outage: 0, degraded: 1, unknown: 2, none: 3 };

/** The impact of the failures in one fabric. */
export function fabricImpact(graph: TopologyGraph): FabricImpact {
  const lines: FabricImpact['lines'] = [];

  const tiers: TierCapacity[] = [];
  for (const role of ['super-spine', 'spine'] as SwitchRole[]) {
    const members = graph.switches.filter((node) => node.role === role);
    if (members.length === 0) continue;
    const down = members.map((node) => downlinkCapacity(graph, node.name)).filter((cap): cap is SwitchCapacity => cap !== null);
    // Without any live state nothing is out; with it, a switch that does not
    // answer (all its links unknown) carries no traffic either
    const outAll = graph.links.some((link) => link.status !== 'unknown')
      ? down.filter((cap) => cap.working === 0).map((cap) => cap.name)
      : [];
    tiers.push({ role, label: TIER_LABELS[role], total: members.length, working: members.length - outAll.length, out: outAll });
    if (outAll.length > 0) {
      const level: ImpactLevel = outAll.length === members.length ? 'outage' : 'degraded';
      lines.push({
        level,
        text: outAll.length === members.length
          ? `No ${TIER_LABELS[role].slice(0, -1)} carries traffic: the fabric is partitioned.`
          : `The fabric runs on ${members.length - outAll.length} of ${members.length} ${TIER_LABELS[role]}: ${outAll.join(', ')} ${outAll.length === 1 ? 'carries' : 'carry'} no traffic.`
      });
    }
  }

  const outSet = new Set(tiers.flatMap((tier) => tier.out));
  const uplinks = graph.switches
    .map((node) => uplinkCapacity(graph, node.name))
    .filter((cap): cap is SwitchCapacity => cap !== null);
  for (const cap of uplinks) {
    if (cap.working === cap.total || cap.unknown === cap.total) continue;
    // A link to a switch that is out is told once, by the line of its tier
    const lostHere = cap.lost.filter((name) => !outSet.has(name));
    const unknownHere = uplinksOf(graph, cap.name).filter((link) => link.status === 'unknown' && !outSet.has(link.upperSwitch)).length;
    if (cap.working > 0 && lostHere.length === 0 && unknownHere === 0) continue;
    lines.push(cap.working === 0
      ? { level: 'outage', text: `${cap.name} has none of its ${plural(cap.total, 'uplink', 'uplinks')} working: it is cut off from the rest of the fabric.` }
      : {
          level: 'degraded',
          text: `${cap.name} has ${cap.working} of ${cap.total} uplinks${cap.lost.length > 0 ? ` (lost ${cap.lost.join(', ')})` : ''}, ${percent(cap.working, cap.total)} of its fabric capacity.`
        });
  }

  const servers = graph.servers.map((server) => serverImpact(graph, server));
  for (const server of servers) {
    if (server.reach === 'cut-off') {
      lines.push({
        level: 'outage',
        text: `${server.name} is cut off${server.networks.length > 0 ? `: ${server.networks.join(', ')} unreachable` : ''}.`
      });
    } else if (server.reach === 'degraded') {
      lines.push({
        level: 'degraded',
        text: `${server.name} runs without redundancy, only through ${server.via.join(', ')}${server.lost.length > 0 ? ` (lost ${server.lost.join(', ')})` : ''}.`
      });
    }
    if (server.reach !== 'cut-off' && server.networksDown.length > 0) {
      lines.push({
        level: server.via.length > 1 ? 'degraded' : 'outage',
        text: `${server.name}: ${server.networksDown.join(', ')} down on ${server.via.length > 1 ? 'one of its leaves' : server.via[0]}.`
      });
    }
  }

  lines.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
  const liveState = graph.links.some((link) => link.status !== 'unknown');
  const level: ImpactLevel = !liveState ? 'unknown' : lines.length === 0 ? 'none' : lines[0].level;
  return { level, lines, tiers, uplinks, servers };
}

/** What a failed fabric link takes away, for its problem: what both of its switches keep. */
export function linkImpactLines(graph: TopologyGraph, link: TopologyLink): string[] {
  if (linkWorks(link)) return [];
  const out: string[] = [];
  const up = uplinkCapacity(graph, link.lowerSwitch);
  if (up) {
    out.push(up.working === 0
      ? `${link.lowerSwitch} has no working uplink left: it is cut off from the fabric.`
      : `${link.lowerSwitch} keeps ${up.working} of ${up.total} uplinks, ${percent(up.working, up.total)} of its fabric capacity.`);
  }
  const down = downlinkCapacity(graph, link.upperSwitch);
  if (down) {
    out.push(down.working === 0
      ? `${link.upperSwitch} has no working downlink left and carries no traffic.`
      : `${link.upperSwitch} keeps ${down.working} of ${down.total} downlinks.`);
  }
  return out;
}

/** What a silent switch takes away: the tier it belongs to, or the servers of a leaf. */
export function switchImpactLines(graph: TopologyGraph, name: string): string[] {
  const node = graph.switches.find((candidate) => candidate.name === name);
  if (!node) return [];
  const impact = fabricImpact(graph);
  const tier = impact.tiers.find((candidate) => candidate.role === node.role);
  const out: string[] = [];
  if (tier && tier.out.includes(name)) {
    out.push(`The fabric runs on ${tier.working} of ${tier.total} ${tier.label}.`);
  }
  if (node.role === 'leaf') {
    const servers = impact.servers.filter((server) => graph.servers.find((s) => s.name === server.name)?.links.some((link) => link.switchName === name));
    const cut = servers.filter((server) => server.reach === 'cut-off').map((server) => server.name);
    const single = servers.filter((server) => server.reach === 'degraded').map((server) => server.name);
    if (cut.length > 0) out.push(`Cut off with it: ${cut.join(', ')}.`);
    if (single.length > 0) out.push(`Without redundancy because of it: ${single.join(', ')}.`);
  }
  return out;
}

/** What a network or VRF that is down on a leaf takes away: the servers there that use it. */
export function placementImpactLines(graph: TopologyGraph, placement: OverlayPlacement): string[] {
  if (placement.kind === 'lag') return [];
  const users = graph.servers.filter((server) =>
    server.links.some((link) => link.switchName === placement.switchName) &&
    server.attachments.some((attachment) => attachment.tenant === placement.owner && (placement.kind === 'vrf' || attachment.network === placement.name)));
  if (users.length === 0) return [`No server on ${placement.switchName} uses it.`];
  return users.map((server) => {
    const impact = serverImpact(graph, server);
    const others = impact.via.filter((leaf) => leaf !== placement.switchName);
    const attachment = server.attachments.find((candidate) => candidate.tenant === placement.owner && (placement.kind === 'vrf' || candidate.network === placement.name));
    const address = attachment?.ipv4 ? ` (${attachment.ipv4.split('/')[0]})` : '';
    return others.length > 0
      ? `${server.name}${address} still reaches it through ${others.join(', ')}.`
      : `${server.name}${address} cannot reach ${placement.owner}/${placement.name}.`;
  });
}
