import { BGP_GRACE_SECONDS, silentSwitches } from '$lib/core/topology/problems';

import type { DeviceSummary } from '$lib/core/orchestron/client';
import type { TopologyGraph, TopologyLink, TopologyServerLink } from '$lib/core/topology/model';

/** pass: as it should be; warn: works, but not fully; fail: broken; unknown: nothing to judge by. */
export type CheckStatus = 'pass' | 'warn' | 'fail' | 'unknown';

/** One check of the fabric check, over every fabric. */
export interface FabricCheck {
  id: string;
  title: string;
  status: CheckStatus;
  /** The result in one line, such as 12 of 12 up. */
  summary: string;
  /** What is not as it should be, one item per line. */
  details: string[];
}

/** What the Check fabric button found, from the state DORSI had at `time`. */
export interface FabricCheckReport {
  time: Date;
  status: CheckStatus;
  checks: FabricCheck[];
}

const STATUS_ORDER: Record<CheckStatus, number> = { fail: 0, warn: 1, unknown: 2, pass: 3 };

/** The worst of statuses: fail before warn before unknown before pass. */
export function worstStatus(statuses: CheckStatus[]): CheckStatus {
  return statuses.reduce<CheckStatus>((worst, status) => (STATUS_ORDER[status] < STATUS_ORDER[worst] ? status : worst), 'pass');
}

function linkName(link: TopologyLink): string {
  return `${link.lowerSwitch} ${link.lowerPort} ↔ ${link.upperSwitch} ${link.upperPort}`;
}

function serverLinkName(link: TopologyServerLink, server: string): string {
  return `${link.switchName} ${link.switchPort} ↔ ${server} ${link.serverPort}`;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** With the fabric in front of the name when there is more than one fabric. */
function named(graph: TopologyGraph, several: boolean, text: string): string {
  return several ? `${graph.fabric}: ${text}` : text;
}

/** The switches of graph in maintenance: their failures are expected. */
function inMaintenance(graph: TopologyGraph): Set<string> {
  return new Set(graph.switches.filter((node) => node.maintenance).map((node) => node.name));
}

function check(id: string, title: string, status: CheckStatus, summary: string, details: string[] = []): FabricCheck {
  return { id, title, status, summary, details };
}

function switchesCheck(graphs: TopologyGraph[], several: boolean): FabricCheck {
  const total = graphs.reduce((sum, graph) => sum + graph.switches.length, 0);
  const anyState = graphs.some((graph) => graph.links.some((link) => link.linkStatus !== 'unknown'));
  if (!anyState) return check('switches', 'Switches report state', 'unknown', `No fabric link reports its state, so it is not known which of the ${total} switch${total === 1 ? '' : 'es'} answer`);
  const silent = graphs.flatMap((graph) => silentSwitches(graph).map((name) => ({ graph, name, maintenance: inMaintenance(graph).has(name) })));
  const unexpected = silent.filter((item) => !item.maintenance);
  return check(
    'switches',
    'Switches report state',
    unexpected.length > 0 ? 'fail' : silent.length > 0 ? 'warn' : 'pass',
    silent.length > 0 ? `${total - silent.length} of ${total} answer` : `All ${total} answer`,
    silent.map((item) => named(item.graph, several, `${item.name}: no state, its links are unknown${item.maintenance ? ' (in maintenance)' : ''}`))
  );
}

function devicesCheck(devices: DeviceSummary[], pendingApprovals: number, notApplied: string[] = []): FabricCheck {
  const without = devices.filter((device) => device.hasRunningConfig === false).map((device) => `${device.name}: no running configuration`);
  const refused = notApplied.map((name) => `${name}: has not taken its configuration, see its device log`);
  const details = [...without, ...refused];
  if (pendingApprovals > 0) details.push(`${plural(pendingApprovals, 'change')} wait for approval in the config queue`);
  if (devices.length === 0) return check('devices', 'Devices configured', 'unknown', 'No devices listed');
  return check(
    'devices',
    'Devices configured',
    without.length > 0 || refused.length > 0 ? 'fail' : pendingApprovals > 0 ? 'warn' : 'pass',
    without.length > 0 ? `${devices.length - without.length} of ${devices.length} have their configuration` : refused.length > 0 ? `${refused.length} switch${refused.length === 1 ? '' : 'es'} did not take ${refused.length === 1 ? 'its' : 'their'} configuration` : pendingApprovals > 0 ? `All ${devices.length} configured, ${plural(pendingApprovals, 'change')} pending` : `All ${devices.length} configured, nothing pending`,
    details
  );
}

/** A check of one status of every fabric link: count up and down, list the down and unknown ones. */
function linkStatusCheck(
  graphs: TopologyGraph[],
  several: boolean,
  id: string,
  title: string,
  what: string,
  statusOf: (link: TopologyLink) => 'up' | 'down' | 'starting' | 'unknown'
): FabricCheck {
  const silent = new Map(graphs.map((graph) => [graph, new Set(silentSwitches(graph))]));
  // The far end of a link to a switch that does not answer explains its state
  const drained = (graph: TopologyGraph, link: TopologyLink): string[] =>
    [link.lowerSwitch, link.upperSwitch].filter((name) => inMaintenance(graph).has(name));
  const why = (graph: TopologyGraph, link: TopologyLink): string => {
    const quiet = [link.lowerSwitch, link.upperSwitch].filter((name) => silent.get(graph)?.has(name));
    const reasons = [
      ...(quiet.length > 0 ? [`${quiet.join(', ')} does not answer`] : []),
      ...drained(graph, link).map((name) => `${name} in maintenance`)
    ];
    return reasons.length > 0 ? ` (${reasons.join(', ')})` : '';
  };
  const all = graphs.flatMap((graph) => graph.links.map((link) => ({ graph, link, status: statusOf(link) })));
  const up = all.filter((item) => item.status === 'up').length;
  const down = all.filter((item) => item.status === 'down');
  const starting = all.filter((item) => item.status === 'starting');
  const unknown = all.filter((item) => item.status === 'unknown');
  if (all.length === 0) return check(id, title, 'unknown', 'No fabric links');
  if (unknown.length === all.length) return check(id, title, 'unknown', `No state for any of the ${plural(all.length, 'link')}`);
  const details = [
    ...down.map((item) => named(item.graph, several, `${linkName(item.link)}: ${what} down${why(item.graph, item.link)}`)),
    ...starting.map((item) => named(item.graph, several, `${linkName(item.link)}: ${what} not up yet (${item.link.bgpDownSeconds ?? 0} s, allowed ${BGP_GRACE_SECONDS} s)`)),
    ...unknown.map((item) => named(item.graph, several, `${linkName(item.link)}: no state${why(item.graph, item.link)}`))
  ];
  // A link of a switch in maintenance may be down: that is expected
  const unexpectedDown = down.filter((item) => drained(item.graph, item.link).length === 0);
  const status: CheckStatus = unexpectedDown.length > 0 ? 'fail' : down.length > 0 || starting.length > 0 || unknown.length > 0 ? 'warn' : 'pass';
  return check(id, title, status, `${up} of ${all.length} up`, details);
}

function cablingCheck(graphs: TopologyGraph[], several: boolean): FabricCheck {
  const fabricLinks = graphs.flatMap((graph) => graph.links.map((link) => ({ graph, name: linkName(link), cabling: link.cablingStatus })));
  const serverLinks = graphs.flatMap((graph) =>
    graph.servers.flatMap((server) => server.links.map((link) => ({ graph, name: serverLinkName(link, server.name), cabling: link.cablingStatus })))
  );
  const all = [...fabricLinks, ...serverLinks];
  const reported = all.filter((item) => item.cabling !== '' && item.cabling !== 'unknown');
  if (reported.length === 0) return check('cabling', 'Cabling as described (LLDP)', 'unknown', 'No link reports what it sees over LLDP');
  const ok = reported.filter((item) => item.cabling === 'ok').length;
  const mismatch = reported.filter((item) => item.cabling === 'mismatch');
  const noNeighbor = reported.filter((item) => item.cabling === 'no-neighbor');
  const details = [
    ...mismatch.map((item) => named(item.graph, several, `${item.name}: miscabled, the far end is another switch, server or port`)),
    ...noNeighbor.map((item) => named(item.graph, several, `${item.name}: no LLDP neighbor`))
  ];
  const notReported = all.length - reported.length;
  const summary = `${ok} of ${reported.length} as described${notReported > 0 ? `, ${notReported} not reported (servers without LLDP)` : ''}`;
  return check('cabling', 'Cabling as described (LLDP)', mismatch.length > 0 ? 'fail' : noNeighbor.length > 0 ? 'warn' : 'pass', summary, details);
}

function serversCheck(graphs: TopologyGraph[], several: boolean): FabricCheck {
  const servers = graphs.flatMap((graph) => graph.servers.map((server) => ({ graph, server })));
  if (servers.length === 0) return check('servers', 'Servers connected', 'pass', 'No servers in the fabric');
  const details: string[] = [];
  let full = 0;
  let degraded = 0;
  let cutOff = 0;
  let unknown = 0;
  for (const { graph, server } of servers) {
    const working = server.links.filter((link) => link.linkStatus === 'up' && link.cablingStatus !== 'mismatch');
    const known = server.links.filter((link) => link.linkStatus !== 'unknown');
    if (server.links.length === 0 || known.length === 0) {
      unknown += 1;
      details.push(named(graph, several, `${server.name}: no state for its links`));
    } else if (working.length === server.links.length) {
      full += 1;
    } else if (working.length === 0) {
      cutOff += 1;
      details.push(named(graph, several, `${server.name}: cut off, no working link`));
    } else {
      degraded += 1;
      const lost = server.links.filter((link) => !working.includes(link)).map((link) => `${link.switchName} ${link.switchPort}`);
      details.push(named(graph, several, `${server.name}: ${working.length} of ${server.links.length} links, lost ${lost.join(', ')}`));
    }
  }
  const parts = [`${full} of ${servers.length} with all their links`];
  if (degraded > 0) parts.push(`${degraded} without redundancy`);
  if (cutOff > 0) parts.push(`${cutOff} cut off`);
  if (unknown > 0) parts.push(`${unknown} without state`);
  const status: CheckStatus = cutOff > 0 ? 'fail' : degraded > 0 || unknown > 0 ? 'warn' : 'pass';
  return check('servers', 'Servers connected', unknown === servers.length ? 'unknown' : status, parts.join(', '), details);
}

function overlayCheck(graphs: TopologyGraph[], several: boolean): FabricCheck {
  const placements = graphs.flatMap((graph) => graph.overlay.map((placement) => ({ graph, placement })));
  if (placements.length === 0) return check('overlay', 'Overlay on the leaves', 'pass', 'No networks, VRFs or server LAGs');
  const details: string[] = [];
  let up = 0;
  let unknown = 0;
  for (const { graph, placement } of placements) {
    const what = placement.kind === 'network' ? `network ${placement.owner}/${placement.name}` : placement.kind === 'vrf' ? `VRF ${placement.owner}/${placement.name}` : `LAG ${placement.name} of ${placement.owner}`;
    const evpn = placement.kind === 'lag' ? 'ethernet segment' : 'EVPN instance';
    if (placement.operStatus === 'down') {
      details.push(named(graph, several, `${what} down on ${placement.switchName}`));
    } else if (placement.evpnStatus === 'down') {
      details.push(named(graph, several, `${what} on ${placement.switchName}: ${evpn} down`));
    } else if (placement.operStatus === 'up') {
      up += 1;
    } else {
      unknown += 1;
      details.push(named(graph, several, `${what} on ${placement.switchName}: not reported by the switch`));
    }
  }
  const failed = placements.length - up - unknown;
  const summary = `${up} of ${placements.length} up${unknown > 0 ? `, ${unknown} not reported` : ''}`;
  // Some platforms report no state for a part of the overlay (EOS for a VRF): no reason to warn
  const status: CheckStatus = failed > 0 ? 'fail' : unknown === placements.length ? 'unknown' : 'pass';
  return check('overlay', 'Overlay on the leaves', status, summary, details);
}

/**
 * Checks the fabrics from the state DORSI reports: that every switch answers
 * and every device has its configuration, that every fabric link has its
 * interfaces and eBGP session up and is cabled as described, that every
 * server has all its links, and that every network, VRF and server LAG is up
 * on its leaves. A switch in maintenance that does not answer, or a link of
 * one that is down, is a warning, not a failure. No traffic is sent: it shows what DORSI sees, not whether
 * packets get through.
 */
export function runFabricChecks(graphs: TopologyGraph[], devices: DeviceSummary[], pendingApprovals: number, time: Date = new Date()): FabricCheckReport {
  const several = graphs.length > 1;
  const checks = [
    switchesCheck(graphs, several),
    devicesCheck(devices, pendingApprovals, graphs.flatMap((graph) => graph.switches.filter((node) => node.configApply?.status === 'not-applied').map((node) => named(graph, several, node.name)))),
    linkStatusCheck(graphs, several, 'interfaces', 'Fabric link interfaces', 'interfaces', (link) => link.linkStatus),
    linkStatusCheck(graphs, several, 'bgp', 'eBGP sessions', 'eBGP session', (link) => {
      if (link.bgpStatus !== 'down') return link.bgpStatus;
      // A session may take its connect-retry time to come up, as the problems allow
      return link.linkStatus === 'up' && (link.bgpDownSeconds ?? BGP_GRACE_SECONDS) < BGP_GRACE_SECONDS ? 'starting' : 'down';
    }),
    cablingCheck(graphs, several),
    serversCheck(graphs, several),
    overlayCheck(graphs, several)
  ];
  return { time, status: worstStatus(checks.map((item) => item.status)), checks };
}

const STATUS_LABEL: Record<CheckStatus, string> = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', unknown: 'N/A' };

/** The report as plain text, to paste into a ticket or a chat. */
export function reportText(report: FabricCheckReport): string {
  const lines = [`DORSI fabric check ${report.time.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC')}: ${STATUS_LABEL[report.status]}`];
  for (const item of report.checks) {
    lines.push(`${STATUS_LABEL[item.status].padEnd(4)}  ${item.title}: ${item.summary}`);
    for (const detail of item.details) lines.push(`        - ${detail}`);
  }
  return lines.join('\n');
}
