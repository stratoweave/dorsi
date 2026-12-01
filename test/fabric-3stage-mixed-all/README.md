# Fabric 3-stage mixed, SR Linux, Cisco NX-OS and Juniper vJunos-switch

leaf1 SR Linux, leaf2 and spine1 Cisco Nexus 9300v, leaf3 and spine2 Juniper
vJunos-switch, each leaf linked to both spines. `ip-fabric-routed.xml`: server<n>
in network web and dbserver<n> in db, on leaf<n>, both routed in VRF t1/main. It
needs an x86_64 host with KVM and nested virtualization, and the images of the
fabric-3stage-mixed-n9kv and fabric-3stage-mixed-vjunos labs.

Verified 2026-12-01 on a first deploy: `make check-all` passes (36 checks: every pair
of vendors, bridged, routed both ways, and with 1500 byte frames), without changes
after it. Over each spine alone too. Verified 2026-11-30: 5 x 300 pings lose none,
restarting dorsi loses no ping, and removing and restoring leaf3-spine1 is clean.

A hung spine (paused 78 s, 4 pings per second, every pair of servers): every flow
recovers. The longest outage is 11.0 s with spine1 (NX-OS) and 11.5 s with spine2
(vJunos): NX-OS has no BFD here, its BGP hold time is 9 s.

This lab found two faults of dorsi on NX-OS, both fixed:
- A spine left out its EVPN sessions with the Junos leaves (`overlay-peer`).
- NX-OS announces BGP graceful restart by default. vJunos then kept its routes
  through a hung NX-OS spine for over 126 s after the session had gone down. dorsi
  turns it off. On a running switch that takes effect when a session comes up anew.
