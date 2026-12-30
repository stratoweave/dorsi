// The demo state: what a DORSI lab answered (fixtures/lab, written by
// scripts/capture-demo-data.sh), loaded on first use and then changed in
// memory by the requests of the UI. Reset drops the changes.

const LAB = import.meta.glob('./fixtures/lab/**/*', {
  query: '?raw',
  import: 'default'
}) as Record<string, () => Promise<string>>;

/** A captured file as text, or null when the lab did not answer it. */
export async function labFile(path: string): Promise<string | null> {
  const load = LAB[`./fixtures/lab/${path}`];
  return load ? load() : null;
}

async function labJson<T>(path: string): Promise<T> {
  const text = await labFile(path);
  if (text === null) throw new Error(`demo: no captured ${path}`);
  return JSON.parse(text) as T;
}

export interface DemoLogEntry {
  event: string;
  timestamp: string;
  conf_diff?: string;
}

export interface DemoDevice {
  info: Record<string, unknown>;
  log: DemoLogEntry[];
}

export interface DemoState {
  /** The body of GET /restconf/data/ip-fabric:ip-fabric, without the wrapper. */
  ipFabric: { fabric: Record<string, any>[] };
  devices: Record<string, DemoDevice>;
}

const ISO_TIME = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d+)?Z$/;

function collectTimes(value: unknown, into: number[]): void {
  if (typeof value === 'string') {
    const match = ISO_TIME.exec(value);
    if (match) into.push(Date.parse(`${match[1]}Z`));
  } else if (Array.isArray(value)) {
    for (const item of value) collectTimes(item, into);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectTimes(item, into);
  }
}

function shiftTimes<T>(value: T, offsetMs: number): T {
  if (typeof value === 'string') {
    const match = ISO_TIME.exec(value);
    if (!match) return value;
    const shifted = new Date(Date.parse(`${match[1]}Z`) + offsetMs).toISOString().slice(0, 19);
    return `${shifted}${match[2] ?? ''}Z` as T;
  }
  if (Array.isArray(value)) return value.map((item) => shiftTimes(item, offsetMs)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, shiftTimes(item, offsetMs)])
    ) as T;
  }
  return value;
}

/**
 * The captured lab is days old: move its clock so the newest event was a
 * quarter of an hour ago. Past the 10 minute window of a flapping link: the
 * captured link went down and up once on purpose, which is 4 changes.
 */
const NEWEST_EVENT_AGE_MS = 15 * 60 * 1000;

async function load(): Promise<DemoState> {
  const tree = await labJson<{ 'ip-fabric:ip-fabric': DemoState['ipFabric'] }>('ip-fabric.json');
  const { devices: names = [] } = await labJson<{ devices?: string[] }>('devices.json');

  const devices: Record<string, DemoDevice> = {};
  for (const name of names) {
    const info = await labJson<Record<string, unknown>>(`device/${name}/info.json`);
    const { log = [] } = await labJson<{ log?: DemoLogEntry[] }>(`device/${name}/log.json`);
    // EOS and NX-OS report defaults DORSI does not render, so StratoWeave
    // keeps a reconciliation entry queued for them forever; it means nothing.
    devices[name] = { info: { ...info, queue_length: 0, pending_approvals: 0 }, log };
  }

  const captured: DemoState = { ipFabric: tree['ip-fabric:ip-fabric'], devices };
  const times: number[] = [];
  collectTimes(captured, times);
  const offset = times.length ? Date.now() - NEWEST_EVENT_AGE_MS - Math.max(...times) : 0;
  return shiftTimes(captured, offset);
}

let state: Promise<DemoState> | null = null;

export function getState(): Promise<DemoState> {
  state ??= load();
  return state;
}

/** Drop all changes and load the captured lab again. */
export function resetDemoState(): void {
  state = null;
}

/** Add an entry to the log of a switch (served newest first). */
export function appendLog(device: DemoDevice, event: string): void {
  device.log.unshift({ event, timestamp: new Date().toISOString() });
}
