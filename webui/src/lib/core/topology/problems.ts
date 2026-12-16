import { FLAP_WINDOW_SECONDS, eventStatusLabel, flappingLinks } from '$lib/core/topology/events';
import { linkImpactLines, placementImpactLines, switchImpactLines } from '$lib/core/topology/impact';
import { selectionKey } from '$lib/core/topology/overlay-view';

import type { MapTarget } from '$lib/core/topology/focus';
import type { LldpNeighbor, OverlayPlacement, TopologyGraph, TopologyLink, TopologyServer, TopologyServerLink, TopologySwitch, ConfigDrift } from '$lib/core/topology/model';

export type ProblemSeverity = 'danger' | 'warning';

export interface FabricProblem {
  id: string;
  severity: ProblemSeverity;
  fabric: string;
  title: string;
  /** What is wrong, with the switches and ports involved. */
  detail: string[];
  /** What the failure takes away from the fabric, such as the uplinks a leaf keeps. */
  impact?: string[];
  /** What to check first. */
  hint: string;
  /** The page of the link or switch, for appHref. */
  href: string;
  /** What to put in focus on the map. */
  target: MapTarget;
  /** The map that shows it, with the network or VRF to select on the overlay map. */
  view: 'underlay' | 'overlay';
  overlayKey?: string;
  /** The switches in maintenance it involves: then it is expected, and shown apart. */
  maintenance: string[];
}

/** A problem before it is known whether a switch in maintenance explains it. */
type FoundProblem = Omit<FabricProblem, 'maintenance'>;

function linkName(link: TopologyLink): string {
  return `${link.lowerSwitch} ${link.lowerPort} ↔ ${link.upperSwitch} ${link.upperPort}`;
}

function sees(neighbor: LldpNeighbor): string {
  return [neighbor.device || '?', neighbor.interface || '?'].join(' ');
}

/** As the CFS compares them: a switch may report a fully qualified name. */
export function isExpected(neighbor: LldpNeighbor, device: string, port: string): boolean {
  return (neighbor.device === device || neighbor.device.startsWith(`${device}.`)) && neighbor.interface === port;
}

/** The ends that see another switch or port than the link describes, as text. */
function mismatchedEnds(link: TopologyLink): string[] {
  const ends = [
    { from: `${link.lowerSwitch} ${link.lowerPort}`, neighbor: link.lowerNeighbor, device: link.upperSwitch, port: link.upperPort },
    { from: `${link.upperSwitch} ${link.upperPort}`, neighbor: link.upperNeighbor, device: link.lowerSwitch, port: link.lowerPort }
  ];
  const out: string[] = [];
  for (const end of ends) {
    if (end.neighbor && !isExpected(end.neighbor, end.device, end.port)) {
      out.push(`${end.from} sees ${sees(end.neighbor)}, expected ${end.device} ${end.port}.`);
    }
  }
  return out;
}

/**
 * A session can take up to its connect-retry time, 120 seconds by default on
 * SR Linux, to establish after its link comes up or the configuration
 * changes; it is only a problem once it stays down this long on a working
 * link. A backend that does not report how long counts as past it.
 */
export const BGP_GRACE_SECONDS = 120;

/** The problems of one link, the cause first: a miscabled link also has its eBGP session down. */
function linkProblems(graph: TopologyGraph, link: TopologyLink): FoundProblem[] {
  const fabric = graph.fabric;
  const impact = linkImpactLines(graph, link);
  const base = {
    fabric,
    impact,
    href: `/services/ip-fabric-link/${encodeURIComponent(link.routeId)}`,
    target: { kind: 'link', id: link.id } as MapTarget,
    view: 'underlay' as const
  };
  if (link.cablingStatus === 'mismatch') {
    const detail = mismatchedEnds(link);
    if (detail.length === 0) detail.push(`${linkName(link)}: an end sees another switch or port over LLDP.`);
    if (link.bgpStatus === 'down') detail.push('The eBGP session is down because of it.');
    return [{
      ...base,
      id: `${link.id}|cabling`,
      severity: 'danger',
      title: `Miscabled link ${linkName(link)}`,
      detail,
      hint: 'The cable is plugged into another port than the fabric describes. Move it to the expected port, or change the link if the cabling is right.'
    }];
  }
  if (link.linkStatus === 'down') {
    return [{
      ...base,
      id: `${link.id}|link`,
      severity: 'danger',
      title: `Link down ${linkName(link)}`,
      detail: ['The interfaces on the link are down.'],
      hint: 'Check that the cable is plugged in at both ends and that the optics work.'
    }];
  }
  const problems: FoundProblem[] = [];
  if (link.linkStatus === 'up' && link.bgpStatus === 'down' && (link.bgpDownSeconds ?? BGP_GRACE_SECONDS) >= BGP_GRACE_SECONDS) {
    problems.push({
      ...base,
      id: `${link.id}|bgp`,
      severity: 'danger',
      title: `eBGP down ${linkName(link)}`,
      detail: [`The interfaces are up, but the eBGP session has not established for ${link.bgpDownSeconds ?? BGP_GRACE_SECONDS} s.`],
      hint: link.cablingStatus === 'ok'
        ? 'The cabling is right: check that the session is enabled on both switches and that their addresses and AS numbers match.'
        : 'Check the cabling, that the session is enabled on both switches and that their addresses and AS numbers match.'
    });
  }
  if (link.cablingStatus === 'no-neighbor') {
    problems.push({
      ...base,
      id: `${link.id}|lldp`,
      severity: 'warning',
      title: `No LLDP neighbor ${linkName(link)}`,
      detail: ['The link is up, but no end sees an LLDP neighbor, so DORSI cannot check where the cable goes.'],
      hint: 'LLDP may be off on the far end, or the link has only just come up.'
    });
  }
  return problems;
}

/**
 * The switches DORSI gets no state from: every link of the switch has an
 * unknown status while other links of the fabric are known. The status of a
 * link is unknown when one of its ends cannot be read, and the one switch that
 * all such links share is the one that does not answer.
 */
export function silentSwitches(graph: TopologyGraph): string[] {
  const known = (link: TopologyLink) => link.linkStatus !== 'unknown';
  if (!graph.links.some(known)) return [];
  return graph.switches
    .map((node) => node.name)
    .filter((name) => {
      const links = graph.links.filter((link) => link.lowerSwitch === name || link.upperSwitch === name);
      return links.length > 0 && !links.some(known);
    });
}

function silentSwitchProblem(graph: TopologyGraph, name: string): FoundProblem {
  const fabric = graph.fabric;
  return {
    impact: switchImpactLines(graph, name),
    id: `${fabric}|${name}|silent`,
    severity: 'danger',
    fabric,
    title: `No state from ${name}`,
    detail: [`DORSI gets no state from ${name}, so the state of its links is unknown.`],
    hint: 'Check that the switch is running and that its management address answers NETCONF.',
    href: `/devices/${encodeURIComponent(name)}`,
    target: { kind: 'switch', name },
    view: 'underlay'
  };
}

function serverLinkName(link: TopologyServerLink, server: string): string {
  return `${link.switchName} ${link.switchPort} ↔ ${server} ${link.serverPort}`;
}

/** The problems of the links of one server. Only the leaf end of a server link can be read. */
function serverProblems(fabric: string, server: TopologyServer, silent: Set<string>): FoundProblem[] {
  const base = { fabric, href: `/services/ip-fabric-server/${encodeURIComponent(server.routeId)}`, view: 'underlay' as const };
  const working = server.links.filter((link) => link.linkStatus === 'up' && link.cablingStatus !== 'mismatch');
  const problems: FoundProblem[] = [];
  for (const link of server.links) {
    if (silent.has(link.switchName)) continue;
    if (link.cablingStatus === 'mismatch' && link.neighbor) {
      problems.push({
        ...base,
        target: { kind: 'server-link', id: link.id },
        id: `${server.name}|${link.id}|cabling`,
        severity: 'danger',
        title: `Miscabled server link ${serverLinkName(link, server.name)}`,
        detail: [`${link.switchName} ${link.switchPort} sees ${sees(link.neighbor)}, expected ${server.name} ${link.serverPort}.`],
        hint: 'The cable is plugged into another server or server port than the fabric describes. Move it, or change the server link if the cabling is right.'
      });
    } else if (link.linkStatus === 'down') {
      const others = working.map((other) => other.switchName).filter((name) => name !== link.switchName);
      problems.push({
        ...base,
        target: { kind: 'server-link', id: link.id },
        id: `${server.name}|${link.id}|link`,
        // A server that still has a working link has lost redundancy, not its connection
        severity: working.length > 0 ? 'warning' : 'danger',
        title: `Server link down ${serverLinkName(link, server.name)}`,
        detail: [
          `The leaf port ${link.switchName} ${link.switchPort} is down.`,
          working.length === 0
            ? `${server.name} has no working link to the fabric.`
            : others.length > 0
              ? `${server.name} still reaches the fabric through ${[...new Set(others)].join(', ')}, without redundancy.`
              : `${server.name} still reaches the fabric through its other link to ${link.switchName}.`
        ],
        hint: 'Check the cable and the network interface of the server.'
      });
    }
  }
  return problems;
}

/**
 * The problems of the overlay on one leaf: a network or VRF whose network
 * instance or EVPN instance is down, and a server LAG that is down while its
 * ports are up (LACP did not come up) or whose ethernet segment is down. A LAG
 * with its ports down is a server link problem already.
 */
function overlayProblems(graph: TopologyGraph, placement: OverlayPlacement): FoundProblem[] {
  const base = {
    fabric: graph.fabric,
    href: `/devices/${encodeURIComponent(placement.switchName)}`,
    view: 'overlay' as const
  };
  const id = `${placement.kind}|${placement.owner}|${placement.name}|${placement.switchName}`;
  if (placement.kind !== 'lag') {
    const what = placement.kind === 'network' ? 'Network' : 'VRF';
    const instance = placement.kind === 'network' ? 'MAC-VRF' : 'IP-VRF';
    const detail: string[] = [];
    if (placement.operStatus === 'down') detail.push(`The ${instance} ${placement.owner}-${placement.name} on ${placement.switchName} is down.`);
    if (placement.evpnStatus === 'down') {
      detail.push(`Its EVPN instance is down, so ${placement.switchName} exchanges no routes for it with the other leaves.`);
    }
    if (detail.length === 0) return [];
    return [{
      ...base,
      target: { kind: 'switch', name: placement.switchName },
      overlayKey: selectionKey({ kind: placement.kind, tenant: placement.owner, name: placement.name }),
      impact: placementImpactLines(graph, placement),
      id,
      severity: 'danger',
      title: `${what} ${placement.owner}/${placement.name} down on ${placement.switchName}`,
      detail,
      hint: placement.kind === 'network'
        ? 'Check that the network has an interface that is up and that vxlan1 has its VNI on the switch.'
        : 'Check that the VRF has an IRB interface that is up and that vxlan1 has its layer 3 VNI on the switch.'
    }];
  }
  const server = graph.servers.find((candidate) => candidate.name === placement.owner);
  const ports = server?.links.filter((link) => link.switchName === placement.switchName) ?? [];
  const portsUp = ports.length > 0 && ports.every((link) => link.linkStatus === 'up');
  const serverHref = server ? `/services/ip-fabric-server/${encodeURIComponent(server.routeId)}` : base.href;
  if (placement.operStatus === 'down' && portsUp) {
    return [{
      ...base,
      href: serverHref,
      target: { kind: 'server', name: placement.owner, switchName: placement.switchName },
      id,
      severity: 'danger',
      title: `LAG ${placement.name} of ${placement.owner} down on ${placement.switchName}`,
      detail: [
        `${ports.length === 1 ? `The port ${ports[0].switchPort} is` : `The ports ${ports.map((link) => link.switchPort).join(', ')} are`} up, but the LAG is not: LACP has not come up with ${placement.owner}.`
      ],
      hint: `Check that ${placement.owner} bonds the ports with LACP (802.3ad) and that the cables go to the ports the server describes.`
    }];
  }
  if (placement.operStatus === 'up' && placement.evpnStatus === 'down') {
    return [{
      ...base,
      href: serverHref,
      target: { kind: 'server', name: placement.owner, switchName: placement.switchName },
      id,
      severity: 'danger',
      title: `Ethernet segment of ${placement.owner} down on ${placement.switchName}`,
      detail: [`The LAG ${placement.name} is up, but its EVPN ethernet segment is down, so ${placement.switchName} does not forward for ${placement.owner} with its other leaf.`],
      hint: 'Check that the ethernet segment has the same ESI on both leaves of the server and that EVPN is up on the switch.'
    }];
  }
  return [];
}

/** A restored change stays on the list this long after it was found, so that it is seen. */
export const DRIFT_RESTORED_SHOWN_SECONDS = 3600;

/** 2026-12-11T12:00:00Z as 2026-12-11 12:00:00 UTC. */
function utcTime(timestamp: string): string {
  return timestamp.replace('T', ' ').replace(/Z$/, ' UTC');
}

/**
 * How a change made to a switch outside DORSI, such as by hand on the
 * switch, is shown: danger while DORSI has not restored it, a warning while
 * it is restoring it and for an hour after, so that someone finds out who
 * changes the switch; null when not at all.
 */
export function configDriftSeverity(drift: ConfigDrift | null, now: number = Date.now()): ProblemSeverity | null {
  if (!drift) return null;
  if (drift.status === 'not-restored') return 'danger';
  if (drift.status === 'restored' && !(now - Date.parse(drift.lastDetected) < DRIFT_RESTORED_SHOWN_SECONDS * 1000)) return null;
  return 'warning';
}

function configDriftProblem(fabric: string, node: TopologySwitch, now: number): FoundProblem[] {
  const drift = node.configDrift;
  const shown = configDriftSeverity(drift, now);
  if (!drift || !shown) return [];
  const changes = drift.lastChange.length > 0 ? drift.lastChange : ['(no details)'];
  const detail = [
    `Found at ${utcTime(drift.lastDetected)}${drift.count > 1 ? ` (${drift.count} changes on ${node.name} since DORSI started)` : ''}:`,
    ...changes.map((change) => `• ${change}`)
  ];
  const severity = shown;
  let title = `Configuration of ${node.name} changed outside DORSI`;
  let hint = 'Find out who changes the switch by hand: DORSI undoes every change it did not make. Change the fabric in DORSI instead.';
  if (drift.status === 'not-restored') {
    title += ', not restored';
    detail.push(`${node.name} still has the change: DORSI sent its configuration back, but the switch did not take it, or StratoWeave did not send it.`);
    hint = 'Undo the change on the switch by hand, or change the fabric in DORSI if the change is wanted. StratoWeave does not send the same undo twice in a row.';
  } else if (drift.status === 'restored') {
    title += ', restored';
    detail.push(`DORSI restored its configuration on ${node.name}.`);
  } else {
    detail.push(`DORSI is sending its configuration back to ${node.name}.`);
  }
  return [{
    id: `${fabric}|${node.name}|config-drift`,
    severity,
    fabric,
    title,
    detail,
    hint,
    href: `/devices/${encodeURIComponent(node.name)}`,
    target: { kind: 'switch', name: node.name },
    view: 'underlay'
  }];
}

/**
 * A switch that is connected but has not taken its configuration for a while:
 * usually it refused it. RESTCONF answered the change with 204 all the same,
 * so this is where it shows.
 */
function configNotAppliedProblem(fabric: string, node: TopologySwitch): FoundProblem[] {
  const apply = node.configApply;
  if (!apply || apply.status !== 'not-applied') return [];
  return [{
    id: `${fabric}|${node.name}|config-not-applied`,
    severity: 'danger',
    fabric,
    title: `${node.name} has not taken its configuration`,
    detail: [
      `${apply.queued} ${apply.queued === 1 ? 'configuration waits' : 'configurations wait'} to be sent to ${node.name}${apply.pendingSince ? ` since ${utcTime(apply.pendingSince)}` : ''}, although the switch is connected.`,
      'The switch most likely refused it, so it keeps its earlier configuration. The change was still answered with success.'
    ],
    hint: `Read the reason in the device log of ${node.name}. Change the fabric so that the switch accepts it; until then later changes to ${node.name} wait too.`,
    href: `/devices/${encodeURIComponent(node.name)}/log`,
    target: { kind: 'switch', name: node.name },
    view: 'underlay'
  }];
}

/** Links whose interfaces or eBGP session keep going down and up: each change makes the fabric reconverge. */
function flappingProblems(graph: TopologyGraph, now: number): FoundProblem[] {
  const problems: FoundProblem[] = [];
  for (const [item, changes] of flappingLinks(graph.events, now)) {
    const link = graph.links.find((candidate) => `${candidate.lowerSwitch} ${candidate.lowerPort} ${candidate.upperSwitch} ${candidate.upperPort}` === item);
    if (!link) continue;
    const last = changes.slice(-4).map((event) => `${eventStatusLabel(event)} ${event.old} → ${event.new} at ${event.time.slice(11, 19)} UTC`);
    problems.push({
      id: `${link.id}|flapping`,
      severity: 'warning',
      fabric: graph.fabric,
      title: `Flapping link ${linkName(link)}`,
      detail: [
        `${changes.length} changes of its interfaces or eBGP session in the last ${FLAP_WINDOW_SECONDS / 60} minutes${link.changes > changes.length ? `, ${link.changes} since DORSI started` : ''}. The last ones:`,
        ...last.map((line) => `• ${line}`)
      ],
      hint: 'Every change makes the fabric reconverge. Check the optics and the cable for errors; until it is fixed, a link that stays down is better than one that flaps.',
      href: `/services/ip-fabric-link/${encodeURIComponent(link.routeId)}`,
      target: { kind: 'link', id: link.id },
      view: 'underlay'
    });
  }
  return problems;
}

/** The switches a problem is on: those of its link or server link, or the one it names. */
function involvedSwitches(graph: TopologyGraph, target: MapTarget): string[] {
  switch (target.kind) {
    case 'switch':
      return [target.name];
    case 'link': {
      const link = graph.links.find((candidate) => candidate.id === target.id);
      return link ? [link.lowerSwitch, link.upperSwitch] : [];
    }
    case 'server-link': {
      const link = graph.servers.flatMap((server) => server.links).find((candidate) => candidate.id === target.id);
      return link ? [link.switchName] : [];
    }
    case 'server':
      return target.switchName
        ? [target.switchName]
        : (graph.servers.find((server) => server.name === target.name)?.links.map((link) => link.switchName) ?? []);
  }
}

function graphProblems(graph: TopologyGraph, now: number): FabricProblem[] {
  const silent = new Set(silentSwitches(graph));
  // The links of a silent switch are only half known, what is seen of them follows from it
  const links = graph.links.filter((link) => !silent.has(link.lowerSwitch) && !silent.has(link.upperSwitch));
  const found: FoundProblem[] = [
    ...[...silent].map((name) => silentSwitchProblem(graph, name)),
    ...links.flatMap((link) => linkProblems(graph, link)),
    ...flappingProblems(graph, now),
    ...graph.switches.flatMap((node) => configDriftProblem(graph.fabric, node, now)),
    ...graph.switches.flatMap((node) => configNotAppliedProblem(graph.fabric, node)),
    ...graph.servers.flatMap((server) => serverProblems(graph.fabric, server, silent)),
    ...graph.overlay
      .filter((placement) => !silent.has(placement.switchName))
      .flatMap((placement) => overlayProblems(graph, placement))
  ];
  const inMaintenance = new Set(graph.switches.filter((node) => node.maintenance).map((node) => node.name));
  return found.map((problem) => ({
    ...problem,
    maintenance: [...new Set(involvedSwitches(graph, problem.target))].filter((name) => inMaintenance.has(name))
  }));
}

const SEVERITY_ORDER: Record<ProblemSeverity, number> = { danger: 0, warning: 1 };

/**
 * Every problem in the fabrics, the most severe first. Those that involve a
 * switch in maintenance come with it named in `maintenance`; see
 * activeProblems.
 */
export function fabricProblems(graphs: TopologyGraph[], now: number = Date.now()): FabricProblem[] {
  return graphs
    .flatMap((graph) => graphProblems(graph, now))
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

/** The problems no switch in maintenance explains, which need someone to act. */
export function activeProblems(problems: FabricProblem[]): FabricProblem[] {
  return problems.filter((problem) => problem.maintenance.length === 0);
}

/** The switches in maintenance in the fabrics, by fabric. */
export function switchesInMaintenance(graphs: TopologyGraph[]): { fabric: string; name: string }[] {
  return graphs.flatMap((graph) => graph.switches.filter((node) => node.maintenance).map((node) => ({ fabric: graph.fabric, name: node.name })));
}
