import { appendLog, getState, labFile, type DemoState } from '$lib/demo/state';
import { invalidFabricMessage, validateFabric } from '$lib/demo/validate';

// A fetch-compatible request handler that answers every backend API call the
// UI makes from the demo state: the captured lab, changed in memory. Anything
// unrecognized gets a 404 so new call sites fail loudly instead of silently
// rendering nothing.

const RESPONSE_DELAY_MS = 90;

function delay(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, RESPONSE_DELAY_MS + Math.random() * 60));
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/yang-data+json' }
  });
}

function text(data: string, contentType = 'text/plain'): Response {
  return new Response(data, { status: 200, headers: { 'content-type': contentType } });
}

function empty(status = 204): Response {
  return new Response(null, { status });
}

function restconfError(status: number, tag: string, message: string): Response {
  return json(
    {
      'ietf-restconf:errors': {
        error: [{ 'error-type': 'application', 'error-tag': tag, 'error-message': message }]
      }
    },
    status
  );
}

function notFound(message: string): Response {
  return json({ message }, 404);
}

// ── the ip-fabric tree ──

type Entry = Record<string, any>;

/** The keys of the lists in spec/yang/cfs/ip-fabric.yang. */
const LIST_KEYS: Record<string, string[]> = {
  fabric: ['name'],
  switch: ['name'],
  'fabric-link': ['lower-switch', 'lower-port', 'upper-switch', 'upper-port'],
  tenant: ['name'],
  vrf: ['name'],
  network: ['name'],
  placement: ['switch'],
  server: ['name'],
  lag: ['switch'],
  attachment: ['tenant', 'network'],
  link: ['switch', 'switch-port'],
  event: ['id']
};

function keyMatches(entry: Entry, keys: string[], values: string[]): boolean {
  return keys.every((key, index) => String(entry[key] ?? '') === values[index]);
}

/** Merge a configuration into the tree as RESTCONF PATCH does: list entries by key. */
function mergeInto(target: Entry, patch: Entry): void {
  for (const [name, value] of Object.entries(patch)) {
    const keys = LIST_KEYS[name];
    if (keys && Array.isArray(value)) {
      const list: Entry[] = (target[name] ??= []);
      for (const entry of value as Entry[]) {
        const existing = list.find((item) => keyMatches(item, keys, keys.map((key) => String(entry[key] ?? ''))));
        if (existing) mergeInto(existing, entry);
        else list.push(structuredClone(entry));
      }
    } else if (isObject(value) && isObject(target[name])) {
      mergeInto(target[name], value);
    } else {
      target[name] = structuredClone(value);
    }
  }
}

function list(value: unknown): Entry[] {
  return Array.isArray(value) ? (value as Entry[]) : [];
}

function isObject(value: unknown): value is Entry {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function scalar(value: string): unknown {
  if (/^-?(0|[1-9]\d*)$/.test(value)) return Number(value);
  if (value === 'true' || value === 'false') return value === 'true';
  return value;
}

function xmlToJson(element: Element): unknown {
  const children = Array.from(element.children);
  if (children.length === 0) return scalar(element.textContent?.trim() ?? '');
  const out: Entry = {};
  for (const child of children) {
    const name = child.localName;
    const value = xmlToJson(child);
    // A list entry always has children: <network> in an attachment is a leaf.
    if (name in LIST_KEYS && child.children.length > 0) (out[name] ??= []).push(value);
    else if (name in out) out[name] = [...[out[name]].flat(), value];
    else out[name] = value;
  }
  return out;
}

/** The ip-fabric part of a PATCH /restconf/data body, JSON or XML. */
function parsePatch(body: string, contentType: string): Entry | null {
  if (contentType.includes('xml')) {
    const doc = new DOMParser().parseFromString(body, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) return null;
    const root = doc.documentElement.localName === 'ip-fabric'
      ? doc.documentElement
      : Array.from(doc.documentElement.children).find((child) => child.localName === 'ip-fabric');
    return root ? (xmlToJson(root) as Entry) : {};
  }
  try {
    const parsed = JSON.parse(body);
    return isObject(parsed) ? (parsed['ip-fabric:ip-fabric'] ?? parsed['ip-fabric'] ?? {}) : null;
  } catch {
    return null;
  }
}

/** The switches whose configuration a change to these fabric entries touches. */
function touchedSwitches(state: DemoState, fabricName: string, changed: Entry): Set<string> {
  const fabric = state.ipFabric.fabric.find((item) => item.name === fabricName);
  const touched = new Set<string>();
  for (const sw of changed.switch ?? []) touched.add(String(sw.name));
  for (const link of changed['fabric-link'] ?? []) {
    touched.add(String(link['lower-switch']));
    touched.add(String(link['upper-switch']));
  }
  for (const changedServer of changed.server ?? []) {
    const server = fabric?.server?.find((item: Entry) => item.name === changedServer.name) ?? changedServer;
    for (const link of server.connectivity?.link ?? []) touched.add(String(link.switch));
  }
  return touched;
}

/**
 * Where a network without state is up: on the leaves of its servers. DORSI
 * reports that from the switches; the demo has no switches to ask.
 */
function placeNewNetworks(state: DemoState): void {
  for (const fabric of state.ipFabric.fabric) {
    for (const tenant of fabric.tenant ?? []) {
      for (const network of tenant.network ?? []) {
        if (network.state) continue;
        const leaves = new Set<string>();
        for (const server of fabric.server ?? []) {
          const attached = (server.attachment ?? []).some(
            (item: Entry) => item.tenant === tenant.name && item.network === network.name
          );
          if (!attached) continue;
          for (const link of server.connectivity?.link ?? []) leaves.add(String(link.switch));
        }
        if (leaves.size === 0) continue;
        network.state = {
          placement: [...leaves].sort().map((sw) => ({ switch: sw, 'oper-status': 'up', 'evpn-status': 'up' }))
        };
      }
    }
  }
}

function logSent(state: DemoState, switches: Iterable<string>): void {
  for (const name of switches) {
    const device = state.devices[name];
    if (device) appendLog(device, 'sent');
  }
}

function parseListSegment(segment: string): { name: string; key: string[] } | null {
  const eq = segment.indexOf('=');
  if (eq < 0) return null;
  return {
    name: segment.slice(0, eq),
    key: segment.slice(eq + 1).split(',').map((part) => decodeURIComponent(part).trim())
  };
}

function readBody(init: RequestInit | undefined): string {
  return typeof init?.body === 'string' ? init.body : '';
}

// ── the RESTCONF branch (/restconf/...) ──

/**
 * Apply a change to a copy of the tree and keep it only when every fabric it
 * touches is valid: DORSI refuses an invalid fabric as a whole, with status
 * 500 for now (StratoWeave has no better one for a failed transform).
 */
function commit(state: DemoState, change: (candidate: DemoState['ipFabric']) => Response | string[]): Response {
  const candidate = structuredClone(state.ipFabric);
  const touched = change(candidate);
  if (touched instanceof Response) return touched;
  for (const name of touched) {
    const fabric = candidate.fabric.find((item) => item.name === name);
    const errors = fabric ? validateFabric(fabric) : [];
    if (errors.length > 0) return restconfError(500, 'operation-failed', invalidFabricMessage(name, errors));
  }
  state.ipFabric = candidate;
  placeNewNetworks(state);
  return empty();
}

async function handleRestconf(segments: string[], method: string, init: RequestInit | undefined): Promise<Response> {
  const state = await getState();
  const contentType = new Headers(init?.headers).get('content-type') ?? '';

  // PATCH /restconf/data: the Configure page.
  if (segments.length === 1 && segments[0] === 'data') {
    if (method !== 'PATCH') return restconfError(405, 'operation-not-supported', `${method} on /data`);
    const patch = parsePatch(readBody(init), contentType);
    if (patch === null) return restconfError(400, 'malformed-message', 'The body is not well-formed JSON or XML');
    const fabrics = list(patch.fabric);
    const response = commit(state, (candidate) => {
      mergeInto(candidate, patch);
      return fabrics.map((fabric) => String(fabric.name));
    });
    if (response.ok) for (const fabric of fabrics) logSent(state, touchedSwitches(state, String(fabric.name), fabric));
    return response;
  }

  const [root, top, fabricSegment, listSegment, ...rest] = segments;
  if (root !== 'data' || top !== 'ip-fabric:ip-fabric') {
    return restconfError(404, 'invalid-value', `The demo has no /${segments.join('/')}`);
  }

  if (!fabricSegment) {
    if (method === 'GET') return json({ 'ip-fabric:ip-fabric': state.ipFabric });
    return restconfError(405, 'operation-not-supported', `${method} on ip-fabric:ip-fabric`);
  }

  const fabricKey = parseListSegment(fabricSegment);
  const entryKey = listSegment ? parseListSegment(listSegment) : null;
  const keys = entryKey ? LIST_KEYS[entryKey.name] : undefined;
  if (fabricKey?.name !== 'fabric' || !entryKey || !keys || rest.length > 0) {
    return restconfError(404, 'invalid-value', `The demo has no /${segments.join('/')}`);
  }
  const fabricName = fabricKey.key[0];
  const listName = entryKey.name;
  const wrapper = `ip-fabric:${listName}`;
  const find = (tree: DemoState['ipFabric']) => {
    const fabric = tree.fabric.find((item) => item.name === fabricName);
    const entries: Entry[] = fabric?.[listName] ?? [];
    return { fabric, entries, index: entries.findIndex((item) => keyMatches(item, keys, entryKey.key)) };
  };

  const current = find(state.ipFabric);
  if (method === 'GET') {
    return current.index >= 0
      ? json({ [wrapper]: [current.entries[current.index]] })
      : restconfError(404, 'invalid-value', 'Not found');
  }
  if (!current.fabric) return restconfError(404, 'invalid-value', `No fabric ${fabricName}`);

  if (method === 'PUT') {
    let body: Entry | undefined;
    try {
      const parsed = JSON.parse(readBody(init));
      body = Array.isArray(parsed?.[wrapper]) ? parsed[wrapper][0] : undefined;
    } catch {
      body = undefined;
    }
    if (!isObject(body)) return restconfError(400, 'malformed-message', `Expected {"${wrapper}": [entry]}`);
    const existed = current.index >= 0;
    // Operational state stays: it comes from the switches, not from the request.
    const entry: Entry = { ...body, ...(existed && current.entries[current.index].state ? { state: current.entries[current.index].state } : {}) };
    keys.forEach((key, position) => (entry[key] ??= entryKey.key[position]));
    const response = commit(state, (candidate) => {
      const { fabric, entries, index } = find(candidate);
      if (index >= 0) entries[index] = entry;
      else (fabric![listName] ??= []).push(entry);
      return [fabricName];
    });
    if (!response.ok) return response;
    logSent(state, touchedSwitches(state, fabricName, { [listName]: [entry] }));
    return empty(existed ? 204 : 201);
  }

  if (method === 'DELETE') {
    if (current.index < 0) return restconfError(404, 'invalid-value', 'Not found');
    const removed = current.entries[current.index];
    const touched = touchedSwitches(state, fabricName, { [listName]: [removed] });
    const response = commit(state, (candidate) => {
      const { entries, index } = find(candidate);
      entries.splice(index, 1);
      return [fabricName];
    });
    if (response.ok) logSent(state, touched);
    return response;
  }

  return restconfError(405, 'operation-not-supported', `${method} on ${listName}`);
}

// ── the orchestrator branch ──

const LAYER_FORMATS: [string, string][] = [
  ['acton-adata', 'adata'],
  ['json', 'json'],
  ['xml', 'xml']
];

async function handleOrchestron(
  segments: string[],
  search: URLSearchParams,
  acceptHeader: string
): Promise<Response> {
  const state = await getState();

  if (segments[0] === 'device' && segments.length === 1) {
    return json({ devices: Object.keys(state.devices) });
  }

  // Switches take their configuration without approval in DORSI: the queue stays empty.
  if (segments[0] === 'config-queue' && segments.length === 1) {
    return json({ devices: [] });
  }

  if (segments[0] === 'layer' && segments.length === 2) {
    const format = LAYER_FORMATS.find(([needle]) => acceptHeader.includes(needle))?.[1] ?? 'xml';
    const body = await labFile(`layer/${segments[1]}.${format}`);
    return body === null ? notFound(`no layer ${segments[1]}`) : text(body, acceptHeader || 'application/yang-data+xml');
  }

  if (segments[0] === 'device' && segments.length >= 3) {
    const name = decodeURIComponent(segments[1]);
    const device = state.devices[name];
    if (!device) return notFound(`unknown device ${name}`);
    const action = segments[2];

    if (action === 'info') return json(device.info);

    if (action === 'resync') {
      appendLog(device, 'Fetched configuration from device');
      return json({});
    }

    if (action === 'q' && segments.length === 3) return json({});
    if (action === 'q') return notFound(`no queue item ${decodeURIComponent(segments[3])} on ${name}`);

    if (action === 'running' || action === 'target') {
      const format = search.get('format') ?? 'json';
      return text((await labFile(`device/${name}/${action}.${format}`)) ?? `# No ${action} configuration in ${format}`);
    }

    if (action === 'log') return json({ log: device.log });
  }

  return notFound(`unknown API path /${segments.join('/')}`);
}

// ── entry point ──

export function createDemoFetch(): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, 'http://demo.invalid');
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const acceptHeader = new Headers(init?.headers).get('accept') ?? '';

    await delay();

    // The raw path keeps list keys percent-encoded (ethernet-1%2F49): split first, decode per key.
    if (url.pathname.startsWith('/restconf/')) {
      const segments = url.pathname.slice('/restconf/'.length).split('/').filter(Boolean);
      return handleRestconf(segments, method, init);
    }

    const segments = url.pathname.split('/').filter(Boolean);
    return handleOrchestron(segments, url.searchParams, acceptHeader);
  }) as typeof fetch;
}
