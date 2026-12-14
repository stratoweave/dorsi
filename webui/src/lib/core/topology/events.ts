import { arrayAt, numberAt, stringAt } from '$lib/core/util/json';

/** What an event is about, as DORSI reports it. */
export type EventKind = 'fabric-link' | 'server-link' | 'network' | 'vrf' | 'lag';

/** A change of one status of a link, a server link or a part of the overlay, as DORSI saw it. */
export interface FabricEvent {
  id: number;
  /** Such as 2026-12-11T12:00:00Z. */
  time: string;
  kind: EventKind;
  /** A fabric link as 'lower port upper port', a server link as 'server switch port', a network or VRF as 'tenant/name@leaf', a LAG as 'server@leaf'. */
  item: string;
  /** interfaces, bgp or cabling of a link; oper or evpn of a network, VRF or LAG. */
  status: string;
  old: string;
  new: string;
}

/** good: it came back; bad: it failed; neutral: anything else, such as unknown. */
export type EventTone = 'good' | 'bad' | 'neutral';

const KINDS: EventKind[] = ['fabric-link', 'server-link', 'network', 'vrf', 'lag'];

export function buildEvents(fabricApi: unknown): FabricEvent[] {
  const out: FabricEvent[] = [];
  for (const entry of arrayAt(fabricApi, 'state', 'event')) {
    const kind = stringAt(entry, 'kind') as EventKind;
    if (!KINDS.includes(kind)) continue;
    out.push({
      id: numberAt(entry, 'id') ?? 0,
      time: stringAt(entry, 'time'),
      kind,
      item: stringAt(entry, 'item'),
      status: stringAt(entry, 'status'),
      old: stringAt(entry, 'old'),
      new: stringAt(entry, 'new')
    });
  }
  return out.sort((a, b) => a.id - b.id);
}

const GOOD = new Set(['up', 'ok']);
const BAD = new Set(['down', 'mismatch', 'no-neighbor']);

export function eventTone(event: FabricEvent): EventTone {
  if (GOOD.has(event.new) && !GOOD.has(event.old)) return 'good';
  if (BAD.has(event.new)) return 'bad';
  return 'neutral';
}

const STATUS_LABEL: Record<string, string> = {
  interfaces: 'Interfaces',
  bgp: 'eBGP',
  cabling: 'Cabling',
  oper: 'State',
  evpn: 'EVPN'
};

const KIND_LABEL: Record<EventKind, string> = {
  'fabric-link': 'Link',
  'server-link': 'Server link',
  network: 'Network',
  vrf: 'VRF',
  lag: 'LAG'
};

/** The thing an event is about, as people name it: leaf1 ethernet-1/49 ↔ spine1 eth1/1, t1/web on leaf1. */
export function eventItem(event: FabricEvent): string {
  const parts = event.item.split(' ');
  if (event.kind === 'fabric-link' && parts.length === 4) return `${parts[0]} ${parts[1]} ↔ ${parts[2]} ${parts[3]}`;
  if (event.kind === 'server-link' && parts.length === 3) return `${parts[1]} ${parts[2]} ↔ ${parts[0]}`;
  if (event.kind === 'lag') {
    const [server, leaf] = event.item.split('@');
    return `${server} on ${leaf}`;
  }
  const [name, leaf] = event.item.split('@');
  return leaf ? `${name} on ${leaf}` : event.item;
}

export function eventKindLabel(event: FabricEvent): string {
  return KIND_LABEL[event.kind];
}

export function eventStatusLabel(event: FabricEvent): string {
  return event.kind === 'lag' && event.status === 'evpn' ? 'Ethernet segment' : STATUS_LABEL[event.status] ?? event.status;
}

/** The fabric link an event is about, as the id of the link on the map, or null. */
export function eventLinkKey(event: FabricEvent): string | null {
  return event.kind === 'fabric-link' ? event.item : null;
}

/** A link flaps when its interfaces or session changed at least this often in FLAP_WINDOW_SECONDS. */
export const FLAP_CHANGES = 4;
export const FLAP_WINDOW_SECONDS = 600;

/** The fabric links that flap now: 'lower port upper port' → their changes in the window. */
export function flappingLinks(events: FabricEvent[], now: number = Date.now()): Map<string, FabricEvent[]> {
  const recent = new Map<string, FabricEvent[]>();
  for (const event of events) {
    if (event.kind !== 'fabric-link' || (event.status !== 'interfaces' && event.status !== 'bgp')) continue;
    if (!(now - Date.parse(event.time) < FLAP_WINDOW_SECONDS * 1000)) continue;
    recent.set(event.item, [...(recent.get(event.item) ?? []), event]);
  }
  for (const [item, changes] of recent) {
    if (changes.length < FLAP_CHANGES) recent.delete(item);
  }
  return recent;
}

/** How long ago, in words: 12 s ago, 4 min ago, 2 h ago, 3 d ago. */
export function ago(time: string, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(time)) / 1000));
  if (Number.isNaN(seconds)) return '';
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
}
