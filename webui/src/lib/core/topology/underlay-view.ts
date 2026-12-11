import type { TopologyLink, TopologyServerLink } from '$lib/core/topology/model';

/** What the colours of the underlay map show. */
export type ColorBy = 'status' | 'interfaces' | 'bgp' | 'cabling' | 'vendor';

export const COLOR_BY_OPTIONS: { value: ColorBy; label: string }[] = [
  { value: 'status', label: 'Status' },
  { value: 'interfaces', label: 'Interfaces' },
  { value: 'bgp', label: 'eBGP' },
  { value: 'cabling', label: 'Cabling' },
  { value: 'vendor', label: 'Vendor' }
];

/** How a line is drawn: 'plain' has no state to show in this mode, 'muted' steps back for the switches. */
export type LineTone = 'up' | 'down' | 'miscabled' | 'unknown' | 'plain' | 'muted';

/** The tone of a fabric link when the map is coloured by `mode`. */
export function fabricLinkTone(link: TopologyLink, mode: ColorBy): LineTone {
  switch (mode) {
    case 'status':
      // A miscabled link is usually down too, the cabling is the cause
      return link.cablingStatus === 'mismatch' ? 'miscabled' : link.status;
    case 'interfaces':
      return link.linkStatus;
    case 'bgp':
      return link.bgpStatus;
    case 'cabling':
      return cablingTone(link.cablingStatus);
    case 'vendor':
      return 'muted';
  }
}

/** The tone of a server link: it has no eBGP session, and a working one is not highlighted in the status view. */
export function serverLinkTone(link: TopologyServerLink, mode: ColorBy): LineTone {
  switch (mode) {
    case 'status':
      if (link.cablingStatus === 'mismatch') return 'miscabled';
      return link.linkStatus === 'down' ? 'down' : 'plain';
    case 'interfaces':
      return link.linkStatus;
    case 'bgp':
      return 'muted';
    case 'cabling':
      return cablingTone(link.cablingStatus);
    case 'vendor':
      return 'muted';
  }
}

function cablingTone(status: TopologyLink['cablingStatus']): LineTone {
  if (status === 'ok') return 'up';
  if (status === 'mismatch') return 'miscabled';
  if (status === 'no-neighbor') return 'down';
  return 'unknown';
}

export type VendorKey = 'nokia' | 'cisco-nxos' | 'cisco-iosxr' | 'juniper' | 'arista' | 'other';

export interface Vendor {
  key: VendorKey;
  label: string;
}

/** Most specific first: the device type names start with the vendor and the OS, such as CiscoNXOS_10_6_4M. */
const VENDORS: { prefix: string; vendor: Vendor }[] = [
  { prefix: 'NokiaSRLinux', vendor: { key: 'nokia', label: 'Nokia SR Linux' } },
  { prefix: 'CiscoNXOS', vendor: { key: 'cisco-nxos', label: 'Cisco NX-OS' } },
  { prefix: 'CiscoIosXr', vendor: { key: 'cisco-iosxr', label: 'Cisco IOS XR' } },
  { prefix: 'Juniper', vendor: { key: 'juniper', label: 'Juniper Junos' } },
  { prefix: 'Arista', vendor: { key: 'arista', label: 'Arista EOS' } }
];

/** The vendor and OS of a device type, 'other' for a type it does not know. */
export function vendorOf(type: string): Vendor {
  const known = VENDORS.find((entry) => type.toLowerCase().startsWith(entry.prefix.toLowerCase()));
  return known?.vendor ?? { key: 'other', label: type || 'Unknown type' };
}

/** The vendors of the switches, each once, in the order of VENDORS. */
export function vendorsIn(types: string[]): Vendor[] {
  const seen = new Map<VendorKey, Vendor>();
  for (const type of types) {
    const vendor = vendorOf(type);
    if (!seen.has(vendor.key)) seen.set(vendor.key, vendor.key === 'other' ? { key: 'other', label: 'Other' } : vendor);
  }
  const order = [...VENDORS.map((entry) => entry.vendor.key), 'other'];
  return [...seen.values()].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}
