import type { TourStep } from '$lib/demo/tour/types';

export const TOUR_STEPS: TourStep[] = [
  {
    route: '/',
    title: 'Welcome to DORSI',
    body: 'DORSI configures an EVPN-VXLAN data center fabric from one service model. This demo runs in your browser on data captured from a lab of seven switches from four vendors: Nokia SR Linux, Arista EOS, Cisco NX-OS and Juniper vJunos-switch. Nothing here touches a real network. Click Next for a short lap, or skip and explore.'
  },
  {
    route: '/',
    target: 'topology',
    title: 'The fabric',
    body: 'Spines above, leaves below, servers under the leaves, with the state of each link, its eBGP session and its cabling as LLDP sees it. Underlay shows the switches and links, Overlay the EVPN networks and VRFs on the leaves, Table the same as rows. Click a switch to open it.'
  },
  {
    route: '/',
    target: 'health',
    title: 'Health at a glance',
    body: 'How much of each tier carries traffic, and whether every server has all its links. A Problems button shows up only when something is wrong; it opens the list, and each problem can be shown on the map. Events and Check fabric open in a window too.'
  },
  {
    route: '/',
    target: 'nav-services',
    title: 'One model in',
    body: 'Switches, links, servers and tenants: that is all DORSI is told. It holds no switch configuration. DORSI derives the addresses, AS numbers, VNIs, route targets and ethernet segments itself.'
  },
  {
    route: '/services/ip-fabric-server',
    target: 'service-list',
    title: 'Servers and their networks',
    body: 'Each server names its leaves and the networks it joins, with a VLAN of its own on each. Open one to change it: saving sends the change, and the switches it touches log it.'
  },
  {
    route: '/devices/leaf2',
    target: 'device-head',
    title: 'A Cisco NX-OS leaf',
    body: 'Its state, role, version and address on one line; below, its ports with the switch or server at the other end, and the YANG modules it announced. DORSI configures NX-OS through its native model, over NETCONF like the others.'
  },
  {
    route: '/devices/leaf2/config',
    target: 'config-viewer',
    title: 'What the switch holds',
    body: 'Running is what the switch has, target what DORSI wants it to have, in XML, JSON, GData or AData.'
  },
  {
    route: '/devices/leaf2/log',
    target: 'log-history',
    title: 'What DORSI sent',
    body: 'Every configuration DORSI sent to this switch, with its diff.'
  },
  {
    route: '/layers',
    target: 'layer-viewer',
    title: 'From the model to the switches',
    body: 'Layer 0 is the fabric as written. Layer 1 is what each switch must do, the same for every vendor. Layer 2 is the configuration of each switch in its own YANG model.'
  },
  {
    route: '/configure',
    target: 'configure-editor',
    title: 'Change the fabric',
    body: 'Paste a RESTCONF PATCH body, JSON or XML, or pick one under "Try a change" in the demo bar below. DORSI checks the whole fabric first and refuses a change that breaks it, such as two networks on one VLAN of a server, with every reason. A valid one shows up in the Overlay view. That is the tour: restart it any time from the demo bar.'
  }
];
