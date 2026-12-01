# Fabric 3-stage mixed, Cisco Nexus 9300v

Three-stage Clos of SR Linux and Cisco NX-OS: leaf1 and spine2 SR Linux,
leaf2, leaf3 and spine1 Nexus 9300v (NX-OS 10.6(4)M), each leaf linked to
both spines, and a server on each leaf. `ip-fabric.xml` is the underlay,
`ip-fabric-overlay.xml` adds the EVPN-VXLAN overlay, bridged (`make
check-overlay`), and `ip-fabric-routed.xml` routes its networks in a VRF (`make
check-routed`).

Nexus 9300v is a VM: it needs an x86_64 host with KVM and the vrnetlab image
`vrnetlab/cisco_n9kv:9300-10.6.4.M`, built from `nexus9300v64.10.6.4.M.qcow2`.
It boots in about 6 to 15 minutes. `CLAB_MGMT_PASSTHROUGH` gives mgmt0 the
container's address (172.31.42.x/24), the `management-address` of the switch
in `ip-fabric.xml`: dorsi connects there and keeps it on mgmt0.

## Status

dorsi configures NX-OS through its native model (`Cisco-NX-OS-device`). It
connects through its own NETCONF adapter, a copy of StratoWeave's
(`src/dorsi/netconf_adapter.act`), because NX-OS requires a filter in
`<get-config>` (issue 7 of the StratoWeave issues doc). The fixups are in
`src/dorsi/netconf_fixups.act`. No change to StratoWeave is needed.

Verified 2026-11-30 with that adapter: the first deploy of
`ip-fabric-routed.xml` passes `make check-routed`, 300 pings on the routed
path lose none, and dorsi makes no change while nothing changes. Removing
and restoring a fabric link, twice, is clean. Restarting dorsi sends one edit
that sets no new values and loses no ping. A change of the networks of a server
port costs all networks of the port about 2 s (30 s before the port was a
spanning tree edge trunk): NX-OS takes the port down and up.

Verified 2026-11-26 on the x86 lab host: dorsi configures all three NX-OS
switches in one commit and makes no change after it. All eBGP sessions
are established, leaf2 reaches the loopbacks of leaf3 over both spines
(ECMP), the loopbacks of every switch reach each other between SR Linux
and NX-OS, and 9000 byte pings with DF set pass on the fabric links. LLDP
cabling is ok on every link.

dorsi polls the state of each NX-OS fabric port with a `<get>` of the
native model: the port's operSt, its LLDP neighbor and the state of its BGP
session. Every link reports link, BGP and cabling status on both ends. With
e1-49 of leaf1 down, the link to spine1 went down at once, and the
cabling became no-neighbor after the 120 s LLDP hold time. All three were
back within a minute of bringing the port up.

### Overlay

`ip-fabric-overlay.xml`: network t1/web joins server1 (leaf1, SR Linux) and
server3 (leaf3, NX-OS), tagged with VLAN 30. Network t1/db joins server2
(leaf2) and server3, both on NX-OS, untagged. NX-OS bridges a network in one
VLAN of the switch. dorsi does not translate VLAN tags on NX-OS, so that VLAN
is the tag of the network's servers there (VLAN 30 for web), or the internal
VLAN of the network for an untagged one (db). A server port trunks the VLANs
of its networks, with the untagged one as its native VLAN. Every NX-OS leaf
has a VTEP on lo0 (nve1), each VNI floods by ingress replication, and EVPN
runs on the eBGP sessions of the links. A spine keeps every route target and
passes the routes on with their next hop unchanged.

`ip-fabric-routed.xml` routes web and db in VRF t1/main (symmetric IRB). An
NX-OS leaf has the anycast gateway on the VLAN interface of each network, in
the VRF. The VRF has its layer 3 VNI on a VLAN of its own, with a VLAN
interface, associated with the VRF on nve1. BGP in the VRF advertises its
connected routes, the subnets, as IP prefix routes. server1 reaches server2
through the gateway of web on leaf1 (SR Linux). server2 answers through the
gateway of db on leaf2 (NX-OS), which has no server in web and routes to it
over the layer 3 VNI.

Verified 2026-11-26:
- Bridged: dorsi configures the overlay in one commit and makes no change
  after it. `make check-overlay` passes, including 1500 byte frames.
- Removal: taking db off server3 removes the native VLAN of its port, and
  the VLAN and VNI of db, from leaf3.
- Routed: `make check-routed` passes. 200 pings at 0.2 s lose none on each
  routed path. leaf2 has web as an IP prefix route from leaf1 and the hosts
  as /32 routes. Networks and VRF are up on every leaf.
- From routed to bridged and back: the VLAN interfaces, VRF, layer 3 VLAN
  and VNI go and come back cleanly.
- The first ping through a gateway right after the routing comes up can lose
  one reply, while the gateway resolves the host (ARP glean). Run
  `check-routed` again if that happens.

### Server LAGs

`ip-fabric-lag.xml` (`make check-lag`) adds server4 to web, on a port channel with
LACP of two ports of leaf2. Verified 2026-11-30: `make check-lag` passes on the first
deploy. Shutting either member, bringing it back, and restarting dorsi lose no
ping (5 per second). Removing server4 leaves nothing of it. The state of the LAG
is reported. It needs `feature lacp`, in `n9kv-startup.cfg`.

Not possible on Nexus 9300v, as the switch itself says:
- A dual-homed server: `This platform does not support EVPN multihoming`. The CFS
  refuses it, unless the two leaves are a `leaf-pair` (vPC, below).
- BFD: NX-OS takes the configuration, but every session stays down and it sends no
  BFD packet (`Hardware offload is not supported`). dorsi runs no BFD on links to
  NX-OS. Its BGP sessions have short timers instead, 3 s and 9 s, which the other
  end takes over. A hung spine1 (NX-OS, paused 45 s) cut flows for up to 8.2 s, 80 s
  with the default timers. NX-OS spreads the packets of a flow over its paths, so
  flows also lose some packets without a long gap: 63 to 79 of 325 pings, measured
  before dorsi turned off BGP graceful restart (see fabric-3stage-mixed-all). No session dropped in a quiet lab in 3 minutes.

### vPC (leaf-pair)

`ip-fabric-vpc.xml` (`make check-vpc`) makes leaf2 and leaf3 a vPC domain (a
`leaf-pair` of the CFS, two links between them), with server5 in web dual-homed to
both. Every network of one leaf is placed on both, the leaves share a VTEP address,
and an infra VLAN over the peer link routes between them. It needs `feature vpc`, in
`n9kv-startup.cfg`.

Verified 2026-12-01 on Nexus 9300v:
- `make check-vpc` passes on the first deploy, which takes a few minutes to settle,
  and dorsi makes no change after it.
- Untouched, 5 flows of 1500 pings lose none. Restarting dorsi loses no ping.
- Removing server5 and adding it back is clean.
- Removing the pair leaves nothing of it in the configuration.

Not reliable on Nexus 9300v, so failover is NOT verified:
- With a peer link of two ports, disabling server5's port of leaf3, one port of the
  peer link, or the uplinks of a leaf left flows dead until something else changed,
  some with duplicates. leaf3 had the right MAC entries (by the peer link) and sent no
  frame on it. Disabling the port of leaf2 cost 2.7 s.
- With a peer link of one port all ten times a port of server5 was disabled healed, in
  2.5 to 14.4 s. Enabling it left a flow dead until the end of the measurement twice in
  ten. Flows also stopped in quiet periods after a change, for up to 15 s, without an
  event in the log. Disabling the uplinks still left flows dead and duplicates.
- With the whole peer link down the secondary suspends its vPC ports, and flows of
  server5 with servers on that leaf are cut too.
- Whether this is the data plane of the virtual switch or the configuration is not
  known. It has to be tried on hardware before anyone relies on it.

After a pair is removed, the leaf that was vPC secondary keeps its loopback down, and so
its VTEP, although it is configured up. `shutdown` and `no shutdown` on loopback0 heal
it; dorsi does not do that.

`ip arp synchronize` is left out: NX-OS refuses to delete its configuration
(`Cannot delete object of class:arpEntity`), and a pair could not be removed.
