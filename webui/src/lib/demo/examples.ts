// Changes to try on the Apply Config page, fitted to the captured lab
// (fixtures/lab): every server sits on one leaf, network t1/web on VLAN 30
// and t1/db on VLAN 40; leaf2 is Cisco NX-OS.

export interface DemoExample {
  id: string;
  label: string;
  payload: unknown;
}

function backup(servers: { name: string; vlan: number; address: string }[]): unknown {
  return {
    'ip-fabric:ip-fabric': {
      fabric: [
        {
          name: 'dc1',
          tenant: [{ name: 't2', network: [{ name: 'backup' }] }],
          server: servers.map((server) => ({
            name: server.name,
            attachment: [{ tenant: 't2', network: 'backup', vlan: server.vlan, 'ipv4-address': server.address }]
          }))
        }
      ]
    }
  };
}

export const DEMO_EXAMPLES: DemoExample[] = [
  {
    id: 'add-network',
    label: 'Add a network (valid)',
    payload: backup([
      { name: 'server1', vlan: 20, address: '10.30.30.11/24' },
      { name: 'server3', vlan: 20, address: '10.30.30.13/24' }
    ])
  },
  {
    id: 'vlan-clash',
    label: 'Two networks on one VLAN (refused)',
    payload: backup([{ name: 'server1', vlan: 30, address: '10.30.30.11/24' }])
  },
  {
    id: 'nxos-vlans',
    label: 'Two VLANs on an NX-OS leaf (refused)',
    payload: backup([
      { name: 'server2', vlan: 20, address: '10.30.30.12/24' },
      { name: 'dbserver2', vlan: 21, address: '10.30.30.22/24' }
    ])
  }
];
