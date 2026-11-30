# Fabric 3-stage mixed, Juniper vJunos-switch

Three-stage Clos of SR Linux and Junos: leaf1 and spine2 SR Linux, leaf2, leaf3
and spine1 vJunos-switch 24.4R2.23 (EX9214). It needs an x86_64 host with KVM
and nested virtualization, and the vrnetlab image
`vrnetlab/juniper_vjunos-switch:24.4R2.23`.

## Underlay

dorsi connects through its own NETCONF adapter (`src/dorsi/netconf_adapter.act`
and `netconf_fixups.act`): every commit warns `requires 'BGP' license`, which
StratoWeave's client takes for a failure (issues 5 and 6 of the StratoWeave
issues doc). No change to StratoWeave is needed.

Verified 2026-11-30: `make check-underlay` passes, link, BGP and cabling state
are up/up/ok on every link, dorsi logs no error, and removing and restoring a
link, and restarting dorsi, leave the fabric whole.

## Overlay: not in dorsi yet

Tried by hand 2026-11-30, between leaf2 and leaf3 through spine1: 50 pings
between their IRB interfaces lose none, also with 1500 byte packets and DF.
What it takes:
- A `mac-vrf` with EX style `vlans` (not `bridge-domains`), `vtep-source-interface
  lo0.0`, and the port unit (`flexible-ethernet-services`, `vlan-bridge`) both in
  the instance and in its VLAN.
- EVPN on sessions of its own between the loopbacks, `multihop` on both ends and
  `no-nexthop-change` on the spine, like the `overlay-peer` of cRPD. On the
  sessions of the links a leaf hides the routes: `Protocol nexthop is not on
  the interface`, also with `accept-remote-nexthop`.
- The commit also warns `requires 'VxLAN' license`; it works without.

Not tried: server traffic, EVPN with an SR Linux leaf or spine, routed networks
between leaves (type 5), and ESI-LAGs.
