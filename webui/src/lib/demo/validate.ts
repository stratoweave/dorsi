// The checks DORSI makes before it configures anything (src/dorsi/underlay.act
// validate_underlay, src/dorsi/overlay.act validate_overlay), with the same
// messages. Only those that need no derived VNIs or internal VLANs: the demo
// does not derive them. A fabric with problems is refused as a whole.

type Entry = Record<string, any>;

const NXOS = 'CiscoNXOS_10_6_4M';

function list(value: unknown): Entry[] {
  return Array.isArray(value) ? (value as Entry[]) : [];
}

interface Cidr {
  address: number;
  length: number;
}

function parseCidr(text: unknown): Cidr | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(String(text ?? ''));
  if (!match) return null;
  const octets = match.slice(1, 5).map(Number);
  const length = Number(match[5]);
  if (octets.some((octet) => octet > 255) || length > 32) return null;
  return { address: octets.reduce((acc, octet) => acc * 256 + octet, 0), length };
}

function hostText(cidr: Cidr): string {
  return [24, 16, 8, 0].map((shift) => Math.floor(cidr.address / 2 ** shift) % 256).join('.');
}

/** The first `bits` bits of an address. */
function prefix(address: number, bits: number): number {
  return Math.floor(address / 2 ** (32 - bits));
}

function serverLeaves(server: Entry): string[] {
  const leaves: string[] = [];
  for (const link of list(server.connectivity?.link)) {
    if (!leaves.includes(String(link.switch))) leaves.push(String(link.switch));
  }
  return leaves;
}

function validateUnderlay(fabric: Entry, switches: Map<string, Entry>): string[] {
  const errors: string[] = [];
  const ids = new Map<number, string>();
  for (const sw of list(fabric.switch)) {
    const id = Number(sw.id);
    if (ids.has(id)) errors.push(`switches ${ids.get(id)} and ${sw.name} have the same id ${id}`);
    else ids.set(id, String(sw.name));
    if (id > 511) errors.push(`switch ${sw.name}: id ${id} is above 511, which the addressing scheme supports`);
  }

  // A port is used by at most one fabric link or server link
  const used = new Map<string, string>();
  const use = (sw: string, port: string, what: string) => {
    const key = `${sw}/${port}`;
    if (used.has(key)) errors.push(`${sw} port ${port} is used by both ${used.get(key)} and ${what}`);
    else used.set(key, what);
  };

  for (const link of list(fabric['fabric-link'])) {
    const what = `the link ${link['lower-switch']} [${link['lower-port']}] <-> ${link['upper-switch']} [${link['upper-port']}]`;
    const lower = switches.get(String(link['lower-switch']));
    const upper = switches.get(String(link['upper-switch']));
    if (!lower) errors.push(`${what}: switch ${link['lower-switch']} does not exist`);
    if (!upper) errors.push(`${what}: switch ${link['upper-switch']} does not exist`);
    use(String(link['lower-switch']), String(link['lower-port']), what);
    use(String(link['upper-switch']), String(link['upper-port']), what);
    const lowerNumber = Number(/(\d+)$/.exec(String(link['lower-port']))?.[1] ?? -1);
    if (lowerNumber < 0 || lowerNumber > 63) {
      errors.push(`${what}: the lower port must end in a number below 64, the addresses are derived from it`);
    }
    if (lower && upper) {
      if (lower.role === 'leaf' && upper.role === 'spine') {
        if ((lower.pod ?? '') !== (upper.pod ?? '')) {
          errors.push(`${what}: leaf ${lower.name} is in ${lower.pod} and spine ${upper.name} in ${upper.pod}`);
        }
      } else if (lower.role === 'spine' && upper.role === 'super-spine') {
        if ((lower.plane ?? '') !== (upper.plane ?? '')) {
          errors.push(`${what}: spine ${lower.name} is in ${lower.plane} and super-spine ${upper.name} in ${upper.plane}`);
        }
      } else {
        errors.push(`${what}: a link joins a leaf to a spine or a spine to a super-spine, not a ${lower.role} to a ${upper.role}`);
      }
    }
  }

  for (const server of list(fabric.server)) {
    const what = `server ${server.name}`;
    const serverPorts = new Set<string>();
    for (const link of list(server.connectivity?.link)) {
      use(String(link.switch), String(link['switch-port']), `${what} [${link['server-port']}]`);
      const sw = switches.get(String(link.switch));
      if (!sw) errors.push(`${what}: switch ${link.switch} does not exist`);
      else if (sw.role !== 'leaf') errors.push(`${what}: ${link.switch} is a ${sw.role}, a server links to a leaf`);
      if (serverPorts.has(String(link['server-port']))) {
        errors.push(`${what}: port ${link['server-port']} is used by more than one link`);
      }
      serverPorts.add(String(link['server-port']));
    }
    const leaves = serverLeaves(server).length;
    const profile = server.connectivity?.profile;
    if (profile === 'single-homed' && leaves !== 1) errors.push(`${what}: a single-homed server links to one leaf, not ${leaves}`);
    if (profile === 'dual-homed' && leaves !== 2) errors.push(`${what}: a dual-homed server links to two leaves, not ${leaves}`);
  }
  return errors;
}

function validateNetworks(fabric: Entry, switches: Map<string, Entry>): string[] {
  const errors: string[] = [];
  const servers = list(fabric.server);
  for (const tenant of list(fabric.tenant)) {
    const vrfs = new Set(list(tenant.vrf).map((vrf) => String(vrf.name)));
    const gateways = new Map<string, { address: number; length: number; network: string }[]>();
    for (const network of list(tenant.network)) {
      const what = `network ${tenant.name}/${network.name}`;
      const attaches = (att: Entry) => att.tenant === tenant.name && att.network === network.name;

      // NX-OS bridges a network in one VLAN on a leaf, whatever its servers send
      const leaves = new Set<string>();
      for (const server of servers) {
        if (list(server.attachment).some(attaches)) for (const leaf of serverLeaves(server)) leaves.add(leaf);
      }
      for (const leaf of leaves) {
        if (switches.get(leaf)?.type !== NXOS) continue;
        const tags: number[] = [];
        for (const server of servers) {
          if (!serverLeaves(server).includes(leaf)) continue;
          for (const att of list(server.attachment)) {
            if (attaches(att) && att.vlan != null && !tags.includes(Number(att.vlan))) tags.push(Number(att.vlan));
          }
        }
        if (tags.length > 1) {
          errors.push(`${what}: its servers on ${leaf} (${NXOS}) use VLANs ${tags.join(', ')}, they must use one VLAN there`);
        }
      }

      const vrf = network.vrf;
      const gateway = network.gateway;
      if (vrf != null) {
        if (!vrfs.has(String(vrf))) errors.push(`${what}: VRF ${vrf} does not exist in tenant ${tenant.name}`);
        if (gateway == null) errors.push(`${what}: a network in a VRF needs a gateway`);
      }
      if (gateway != null && vrf == null) errors.push(`${what}: a gateway needs a vrf`);
      if (gateway != null && vrf != null) {
        const parsed = parseCidr(gateway);
        if (!parsed || parsed.length < 1 || parsed.length > 30) {
          errors.push(`${what}: gateway ${gateway} is not an IPv4 address with a prefix length of 1 to 30, such as 10.10.10.1/24`);
        } else {
          const seen = gateways.get(String(vrf)) ?? [];
          for (const other of seen) {
            const shorter = Math.min(parsed.length, other.length);
            if (prefix(parsed.address, shorter) === prefix(other.address, shorter)) {
              errors.push(`${what}: its subnet overlaps that of network ${tenant.name}/${other.network} in VRF ${vrf}`);
            }
          }
          seen.push({ ...parsed, network: String(network.name) });
          gateways.set(String(vrf), seen);
        }
      }
    }
  }
  return errors;
}

function validateAttachments(fabric: Entry, switches: Map<string, Entry>): string[] {
  const errors: string[] = [];
  const subnets = new Map<string, { subnet: number; length: number; server: string }>();
  const addresses = new Map<string, string>();
  for (const server of list(fabric.server)) {
    const what = `server ${server.name}`;
    const vlans = new Map<string, string>();
    for (const att of list(server.attachment)) {
      const network = `${att.tenant}/${att.network}`;
      const tenant = list(fabric.tenant).find((item) => item.name === att.tenant);
      let gateway: string | null = null;
      if (tenant) {
        const net = list(tenant.network).find((item) => item.name === att.network);
        if (net) gateway = net.gateway ?? null;
        else errors.push(`${what}: network ${network} does not exist`);
      } else {
        errors.push(`${what}: tenant ${att.tenant} does not exist`);
      }
      const vlan = att.vlan != null ? String(att.vlan) : 'untagged';
      if (vlans.has(vlan)) errors.push(`${what}: networks ${vlans.get(vlan)} and ${network} are both on VLAN ${vlan}`);
      else vlans.set(vlan, network);

      const address = att['ipv4-address'];
      if (address == null) continue;
      const parsed = parseCidr(address);
      if (!parsed) {
        errors.push(`${what}: ipv4-address ${address} of network ${network} is not an IPv4 address with a prefix length, such as 10.10.10.11/24`);
        continue;
      }
      const host = hostText(parsed);
      if (addresses.has(host)) errors.push(`${what}: address ${host} is also that of ${addresses.get(host)}`);
      else addresses.set(host, what);
      const subnet = prefix(parsed.address, parsed.length);
      const gw = gateway != null ? parseCidr(gateway) : null;
      if (gw) {
        if (gw.address === parsed.address) {
          errors.push(`${what}: address ${host} is the gateway of network ${network}`);
        } else if (gw.length !== parsed.length || prefix(gw.address, gw.length) !== subnet) {
          errors.push(`${what}: address ${address} is not in the subnet of gateway ${gateway} of network ${network}`);
        }
      }
      const seen = subnets.get(network);
      if (!seen) subnets.set(network, { subnet, length: parsed.length, server: String(server.name) });
      else if (seen.subnet !== subnet || seen.length !== parsed.length) {
        errors.push(`${what}: address ${address} is not in the subnet of server ${seen.server} in network ${network}`);
      }
    }
    if (list(server.attachment).length > 0 && server.connectivity?.profile === 'dual-homed') {
      for (const leaf of serverLeaves(server)) {
        if (switches.get(leaf)?.type === NXOS) {
          errors.push(`${what}: a dual-homed server cannot be attached on ${leaf} (${NXOS}), it has no EVPN multihoming`);
        }
      }
    }
  }
  return errors;
}

/** The problems of a fabric, none when DORSI would configure it. */
export function validateFabric(fabric: Entry): string[] {
  const switches = new Map(list(fabric.switch).map((sw) => [String(sw.name), sw]));
  return [
    ...validateUnderlay(fabric, switches),
    ...validateNetworks(fabric, switches),
    ...validateAttachments(fabric, switches)
  ];
}

/** The message DORSI raises for an invalid fabric (src/dorsi/cfs.act). */
export function invalidFabricMessage(name: string, errors: string[]): string {
  return `fabric ${name} is invalid:\n  ${errors.join('\n  ')}`;
}
