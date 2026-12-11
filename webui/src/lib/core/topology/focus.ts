import type { TopologyGraph } from '$lib/core/topology/model';

/** A part of the map to put in focus: it and what it connects to stand out, the rest steps back. */
export type MapTarget =
  | { kind: 'switch'; name: string }
  | { kind: 'link'; id: string }
  | { kind: 'server'; name: string; /** Only its links to this leaf, such as for a LAG. */ switchName?: string }
  | { kind: 'server-link'; id: string };

export interface MapFocus {
  switches: Set<string>;
  servers: Set<string>;
  /** Fabric link ids. */
  links: Set<string>;
  /** Server link ids. */
  serverLinks: Set<string>;
  /** The target itself, as primaryKey gives it. */
  primary: string;
}

export function primaryKey(kind: MapTarget['kind'], id: string): string {
  return `${kind}:${id}`;
}

function targetKey(target: MapTarget): string {
  return primaryKey(target.kind, target.kind === 'switch' || target.kind === 'server' ? target.name : target.id);
}

/**
 * What stands out with `target` in focus: a switch with its links, the
 * switches and servers at their other ends; a link with its two ends; a
 * server with its links and leaves. null when the target is not on the map
 * (any more).
 */
export function focusOf(graph: TopologyGraph, target: MapTarget | null): MapFocus | null {
  if (!target) return null;
  const focus: MapFocus = {
    switches: new Set(),
    servers: new Set(),
    links: new Set(),
    serverLinks: new Set(),
    primary: targetKey(target)
  };

  if (target.kind === 'switch') {
    if (!graph.switches.some((node) => node.name === target.name)) return null;
    focus.switches.add(target.name);
    for (const link of graph.links) {
      if (link.lowerSwitch !== target.name && link.upperSwitch !== target.name) continue;
      focus.links.add(link.id);
      focus.switches.add(link.lowerSwitch);
      focus.switches.add(link.upperSwitch);
    }
    for (const server of graph.servers) {
      for (const link of server.links) {
        if (link.switchName !== target.name) continue;
        focus.serverLinks.add(link.id);
        focus.servers.add(server.name);
      }
    }
    return focus;
  }

  if (target.kind === 'link') {
    const link = graph.links.find((candidate) => candidate.id === target.id);
    if (!link) return null;
    focus.links.add(link.id);
    focus.switches.add(link.lowerSwitch);
    focus.switches.add(link.upperSwitch);
    return focus;
  }

  if (target.kind === 'server') {
    const server = graph.servers.find((candidate) => candidate.name === target.name);
    if (!server) return null;
    focus.servers.add(server.name);
    for (const link of server.links) {
      if (target.switchName && link.switchName !== target.switchName) continue;
      focus.serverLinks.add(link.id);
      focus.switches.add(link.switchName);
    }
    return focus;
  }

  for (const server of graph.servers) {
    const link = server.links.find((candidate) => candidate.id === target.id);
    if (!link) continue;
    focus.serverLinks.add(link.id);
    focus.servers.add(server.name);
    focus.switches.add(link.switchName);
    return focus;
  }
  return null;
}
