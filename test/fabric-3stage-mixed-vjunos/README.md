# Fabric 3-stage mixed, Juniper vJunos-switch

Three-stage Clos of SR Linux and Junos: leaf1 and spine2 SR Linux, leaf2, leaf3
and spine1 vJunos-switch 24.4R2.23 (EX9214). It needs an x86_64 host with KVM
and nested virtualization, and the vrnetlab image of vJunos-switch. It is the
private package `ghcr.io/stratoweave/vjunos-switch:24.4R2.23` (`docker login
ghcr.io` with a token that can read packages). Without access to it, build it
with [vrnetlab](https://github.com/srl-labs/vrnetlab) from
`vJunos-switch-24.4R2.23.qcow2`, tag it `vjunos-switch:24.4R2.23` and run with
`IMAGE_PATH=`.

## Underlay

dorsi connects through its own NETCONF adapter (`src/dorsi/netconf_adapter.act`
and `netconf_fixups.act`): every commit warns `requires 'BGP' license`, which
StratoWeave's client takes for a failure (issues 5 and 6 of the StratoWeave
issues doc). No change to StratoWeave is needed.

Verified 2026-11-30: `make check-underlay` passes, link, BGP and cabling state
are up/up/ok on every link, dorsi logs no error, and removing and restoring a
link, and restarting dorsi, leave the fabric whole.

## Overlay

`ip-fabric-overlay.xml` (layer 2): network t1/web joins server1 (leaf1, SR Linux,
VLAN 30), server2 (leaf2, VLAN 30) and server3 (leaf3, VLAN 31); t1/db joins
server2 and server3 (VLAN 40).

dorsi makes a `mac-vrf` per network with EX style `vlans` and the VTEP on lo0.
A server port has a `vlan-bridge` unit per VLAN tag, and Junos translates the tag
to the internal VLAN of the network. A leaf has its EVPN sessions between the
loopbacks, with every spine (`overlay-peer`): on the sessions of the
links Junos hides the routes, `Protocol nexthop is not on the interface`. The
commit warns `requires 'VxLAN' license`; it works without.

Verified 2026-11-30:
- `make check-overlay` passes on the first deploy, with SR Linux and vJunos as
  leaves and as spines, across VLAN tags 30 and 31, and with 1500 byte frames.
- 300 pings per network lose none. dorsi makes one commit per switch on the first
  deploy and none after it, and restarting it loses no ping.
- The overlay works over each spine alone (the other paused for 100 s).
- Taking db off server3 leaves nothing of it on leaf3, and web loses no ping.
- Removing and restoring a link of a vJunos leaf.
- The state of the networks, up, and down while the server port is disabled.
  Taking the link of the server down in the lab does not show: the port of the
  VM stays up.

## Routed networks and untagged servers

`ip-fabric-routed.xml` (`make setup-routed`, `make check-routed`) routes web and
db in VRF t1/main with symmetric IRB: the anycast gateway of a network on
`irb.<internal VLAN>`, hosts by MAC/IP routes (type 2), subnets by IP prefix
routes (type 5), both over the layer 3 VNI. server2 is tagged 40 in db, server3
untagged, in the internal VLAN of db as the native VLAN of its port.

Verified 2026-11-30:
- `make check-routed` passes on the first deploy (with server3 still tagged), and
  2 x 300 pings lose none. One commit per switch. Restarting dorsi loses no ping.
- Over each spine alone. Pausing a vJunos spine is a poor test: it loses 70 to 87 s
  until the BGP hold time runs out (measured before BFD), and 50 to 70 s more about a minute
  after it resumes, when Junos restarts its FPC with BGP up.
- From routed to bridged nothing of the routing is left; and back.
- Untagged: 300 pings lose none, web stays tagged on the same port, and going
  back to tagged leaves no native VLAN.
- The state of VRFs and networks is up/up.
- Right after a change the first `check-routed` can lose a reply; run it again.

## Server LAGs

`ip-fabric-lag.xml` (`make check-lag`) adds server4 to web, on an all-active
ESI-LAG of leaf2 and leaf3 (`ae3` on both, with LACP fast, the same system ID
and ESI).

Verified 2026-11-30: `make check-lag` passes and 900 pings lose none. Disabling the
port of one leaf costs 0.8 to 2.7 s in some flows, enabling it none, without
duplicates. The state of the LAG follows on each leaf. Removing server4 leaves
nothing of it and the other servers lose no ping.

Right after server4 starts to talk, `check-lag` can see duplicates for about 0.4 s;
run it again. leaf1 floods an unknown unicast frame to both leaves, and the one
that has the MAC locally forwards it as a known one: the transient duplicates of
RFC 8365, section 8.3.3.

The state of the ethernet segment is up, and down with the port of its leaf. A LAG
to one leaf has no ethernet segment; it passed 150 pings with one of its two
ports cabled.

## BFD

1 s x 3 on every link, SR Linux to Junos and Junos to Junos. Verified 2026-11-30:
every session is up after the first deploy with one commit per switch. Pausing
spine2 (SR Linux) or spine1 (vJunos) for 40 s costs at most 2.8 s (70 to 87 s
without BFD). In a quiet lab no session went down in 5 minutes and 600 pings lost
none. Removing and restoring a link takes its BFD with it.

## Routing over a server LAG

`ip-fabric-lag-routed.xml` (`make setup-lag-routed`, `make check-lag-routed`): server4 on
its ESI-LAG in web, routed to db. Verified 2026-12-01 on a first deploy, no errors.
Disabling the port of either leaf, twice each, costs 0.8 to 3.1 s in some flows, enabling
it none. Quiet periods of 90 s and restarting dorsi lose nothing over 0.7 s.
