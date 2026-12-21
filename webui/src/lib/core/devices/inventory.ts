// The devices of StratoWeave joined with the switches of the fabrics: the
// role, the vendor and the state each switch is in, for the Devices list and
// the page of a device.

import type { DeviceInfo, DeviceSummary } from '$lib/core/orchestron/client';
import { focusOf } from '$lib/core/topology/focus';
import type { SwitchRole, TopologyGraph, TopologySwitch } from '$lib/core/topology/model';
import { activeProblems, fabricProblems, type FabricProblem } from '$lib/core/topology/problems';
import { fabricLinkRows, serverLinkRows, type SeenNeighbor } from '$lib/core/topology/table';
import { vendorOf } from '$lib/core/topology/underlay-view';

export type DeviceTone = 'success' | 'warning' | 'danger' | 'muted';

export interface DeviceState {
  tone: DeviceTone;
  /** A few words, such as "Healthy" or "2 problems". */
  text: string;
  /** The longer story, for a tooltip. */
  detail: string;
}

export interface DeviceRow {
  id: string;
  name: string;
  /** '' for a device in no fabric. */
  fabric: string;
  role: SwitchRole | null;
  /** The id of the switch in the fabric. */
  switchId: number | null;
  vendor: string;
  version: string;
  address: string;
  queued: number;
  pendingApprovals: number;
  maintenance: boolean;
  problems: FabricProblem[];
  state: DeviceState;
  /** 0 when something is wrong, 1 for a warning or no state, 2 when all is well. */
  rank: number;
  /** The order of the roles from the top of the fabric down. */
  roleRank: number;
}

const ROLE_RANK: Record<SwitchRole, number> = { 'super-spine': 0, spine: 1, leaf: 2 };

export const ROLE_LABEL: Record<SwitchRole, string> = { 'super-spine': 'Super-spine', spine: 'Spine', leaf: 'Leaf' };

/**
 * The OS version in a device type, which StratoWeave names after the vendor,
 * the OS and the version, such as AristaEOS_4_36_3_2M: 4.36.3.2M. '' when
 * the type has none.
 */
export function osVersion(type: string | undefined): string {
  const at = type?.indexOf('_') ?? -1;
  if (!type || at < 0) return '';
  const version = type.slice(at + 1).replaceAll('_', '.');
  // NX-OS writes its maintenance release in brackets: 10.6(4)M
  const nxos = vendorOf(type).key === 'cisco-nxos' ? /^(\d+\.\d+)\.(\d+)([A-Za-z]*)$/.exec(version) : null;
  return nxos ? `${nxos[1]}(${nxos[2]})${nxos[3]}` : version;
}

/** The vendor and OS of a device type, such as Arista EOS; '' when unknown. */
export function vendorName(type: string | undefined): string {
  if (!type) return '';
  return vendorOf(type).label;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** The problems that involve a switch: of the switch itself, its links and its servers. */
export function problemsOf(graph: TopologyGraph, problems: FabricProblem[], name: string): FabricProblem[] {
  return problems.filter((problem) => {
    if (problem.fabric !== graph.fabric) return false;
    const target = problem.target;
    if (target.kind === 'switch') return target.name === name;
    if (target.kind === 'server') {
      if (target.switchName) return target.switchName === name;
      return graph.servers.some((server) => server.name === target.name && server.links.some((link) => link.switchName === name));
    }
    return focusOf(graph, target)?.switches.has(name) ?? false;
  });
}

function stateOf(device: DeviceSummary, node: TopologySwitch | null, problems: FabricProblem[]): DeviceState {
  if (node?.maintenance) {
    return { tone: 'muted', text: 'Maintenance', detail: 'Drained for planned work: its problems are expected.' };
  }
  const danger = problems.filter((problem) => problem.severity === 'danger');
  if (danger.length > 0 || problems.length > 0) {
    return {
      tone: danger.length > 0 ? 'danger' : 'warning',
      text: plural(problems.length, 'problem'),
      detail: problems.map((problem) => problem.title).join('\n')
    };
  }
  if (device.hasRunningConfig === false) {
    return { tone: 'warning', text: 'Not synced', detail: 'StratoWeave has not read the configuration of the device yet.' };
  }
  if ((device.pendingApprovals ?? 0) > 0) {
    return { tone: 'warning', text: 'Pending approval', detail: `${plural(device.pendingApprovals ?? 0, 'change')} wait for approval.` };
  }
  if (device.hasRunningConfig === undefined) {
    return { tone: 'muted', text: 'Unknown', detail: 'StratoWeave did not answer for this device.' };
  }
  return { tone: 'success', text: 'Healthy', detail: 'Configured, no problems.' };
}

const RANK: Record<DeviceTone, number> = { danger: 0, warning: 1, muted: 1, success: 2 };

/** A row per device of StratoWeave. `graphs` is null before the fabric is read. */
export function deviceRows(devices: DeviceSummary[], graphs: TopologyGraph[] | null, now: number = Date.now()): DeviceRow[] {
  const switches = new Map<string, { graph: TopologyGraph; node: TopologySwitch }>();
  for (const graph of graphs ?? []) {
    for (const node of graph.switches) switches.set(node.name, { graph, node });
  }
  const problems = activeProblems(fabricProblems(graphs ?? [], now));

  const row = (device: DeviceSummary): DeviceRow => {
    const name = device.name;
    const found = switches.get(name) ?? null;
    const node = found?.node ?? null;
    const own = found ? problemsOf(found.graph, problems, name) : [];
    const state = stateOf(device, node, own);
    const type = device.type || node?.type || '';
    return {
      id: device.id,
      name,
      fabric: found?.graph.fabric ?? '',
      role: node?.role ?? null,
      switchId: node?.id ?? null,
      vendor: vendorName(type),
      version: osVersion(type),
      address: device.address ?? '',
      queued: device.queueLength ?? 0,
      pendingApprovals: device.pendingApprovals ?? 0,
      maintenance: node?.maintenance ?? false,
      problems: own,
      state,
      rank: RANK[state.tone],
      roleRank: node ? ROLE_RANK[node.role] : 3
    };
  };

  return devices.map(row);
}

/** The summary of a device, as the Devices list has it, from its info. */
export function summaryOf(info: DeviceInfo): DeviceSummary {
  const first = info.addresses[0];
  return {
    id: info.id,
    name: info.name || info.id,
    type: info.type,
    address: first ? `${first.address}${first.port ? `:${first.port}` : ''}` : undefined,
    username: info.username,
    queueLength: info.queueLength,
    pendingApprovals: info.pendingApprovals,
    hasRunningConfig: info.hasRunningConfig,
    hasTargetConfig: info.hasTargetConfig,
    approvalRequired: info.approvalRequired
  };
}

export type LinkTone = 'up' | 'down' | 'unknown';

/** A port of a switch in a fabric: a link to another switch or to a server. */
export interface PortRow {
  id: string;
  port: string;
  peer: string;
  peerPort: string;
  peerKind: 'switch' | 'server';
  /** The page of the switch or server at the other end, for appHref. */
  peerHref: string;
  link: LinkTone;
  /** The eBGP session of a fabric link, the LAG of a server; null without one. */
  session: { label: string; status: LinkTone } | null;
  /** What the port sees over LLDP, and whether it is the other end. */
  sees: SeenNeighbor | null;
  rank: number;
}

const collator = new Intl.Collator(undefined, { numeric: true });

/** The ports of a switch with a link in the fabric, the fabric links first. */
export function portRows(graph: TopologyGraph, name: string): PortRow[] {
  const fabric = fabricLinkRows(graph)
    .filter((row) => row.lowerSwitch === name || row.upperSwitch === name)
    .map((row): PortRow => {
      const lower = row.lowerSwitch === name;
      return {
        id: row.id,
        port: lower ? row.lowerPort : row.upperPort,
        peer: lower ? row.upperSwitch : row.lowerSwitch,
        peerPort: lower ? row.upperPort : row.lowerPort,
        peerKind: 'switch',
        peerHref: `/devices/${encodeURIComponent(lower ? row.upperSwitch : row.lowerSwitch)}`,
        link: row.linkStatus,
        session: { label: 'eBGP', status: row.bgpStatus },
        sees: lower ? row.lowerSees : row.upperSees,
        rank: row.rank
      };
    });
  const servers = serverLinkRows(graph)
    .filter((row) => row.leaf === name)
    .map((row): PortRow => ({
      id: row.id,
      port: row.leafPort,
      peer: row.server,
      peerPort: row.serverPort,
      peerKind: 'server',
      peerHref: row.href,
      link: row.linkStatus,
      session: row.lag ? { label: row.lag, status: row.lagStatus || 'unknown' } : null,
      sees: row.leafSees,
      rank: row.rank
    }));
  const byPort = (a: PortRow, b: PortRow) => collator.compare(a.port, b.port);
  return [...fabric.sort(byPort), ...servers.sort(byPort)];
}
