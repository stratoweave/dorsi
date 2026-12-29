# Fabric 3-stage mixed, all four vendors

SR Linux, Cisco NX-OS, Juniper vJunos-switch and Arista EOS in one fabric:

| Switch | Vendor |
| --- | --- |
| leaf1 | Nokia SR Linux 25.3.2 |
| leaf2, spine1 | Cisco Nexus 9300v, NX-OS 10.6(4)M |
| leaf3, spine2 | Juniper vJunos-switch 24.4R2.23 |
| leaf4, spine3 | Arista cEOS-lab 4.36.3.2M |

Each leaf is linked to all three spines. `ip-fabric-routed.xml`: server<n> in
network web and dbserver<n> in db, on leaf<n>, both routed in VRF t1/main. It
needs an x86_64 host with KVM and nested virtualization and the private
images `ghcr.io/stratoweave/n9kv:9300-10.6.4.M`,
`ghcr.io/stratoweave/vjunos-switch:24.4R2.23` and
`ghcr.io/stratoweave/ceos:4.36.3.2M` (or your own builds, see the READMEs of
fabric-3stage-mixed-n9kv, fabric-3stage-mixed-vjunos and fabric-3stage-mixed).
CI runs it on the self-hosted runner with the `VM-Host` label
(`.github/workflows/lab-test-vm.yml`).

`make wait` waits until every switch has booted: about 6 minutes, most of it
for NX-OS. `make check-all` pings every pair of leaves, bridged in web and in
db and routed between them both ways, and with 1500 byte frames to the next
leaf: 64 checks, and it lists the ones that fail.

Verified 2026-12-07 with all four vendors on a first deploy: `make check-all`
passes, 64 of 64, twice in a row. All 12 fabric links are up, with their BGP
session up and their cabling ok, and web and db are up on all four leaves.
VRF t1/main is up on leaf4 too, with its EVPN instance up while Vxlan1
bridges the VRF on its VNI: removing `vxlan vrf t1-main vni` on leaf4 by hand
turned it down within 8 s, and back up once the mapping was there again
(verified 2026-12-29).

This lab found one fault of dorsi on EOS, fixed: EOS sent the MAC/IP routes
of the hosts of a routed network without the layer 3 VNI, so NX-OS and vJunos,
unlike SR Linux, had no route to them, and routed traffic between them and
leaf4 was lost. On a start of dorsi, leaf4 logs one refused edit (`no interface
Vlan4097`) and one `txid mismatch` before dorsi follows the VLAN interface that
EOS adds for the layer 3 VNI; both pass without a lost ping.

Earlier, with three vendors (SR Linux, NX-OS, vJunos):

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

## Changes over the API

Two files change the running fabric, as in steps 4 and 5 of
[docs/demo.md](../../docs/demo.md):

- `demo-add-network.xml` adds network `t2/backup` for server1 (leaf1, SR Linux)
  and server3 (leaf3, vJunos), both on VLAN 50, 10.50.0.11 and 10.50.0.13.
- `demo-invalid.xml` puts that network on VLAN 30 of server1, which `t1/web`
  uses: dorsi refuses the change as a whole and `t2/backup` keeps working.

The servers do not have VLAN 50 when the lab starts:

```sh
N=dorsi-fabric-3stage-mixed-all
docker exec $N-server1 sh -c 'ip link add link eth1 name eth1.50 type vlan id 50; ip link set eth1.50 up; ip address add 10.50.0.11/24 dev eth1.50'
docker exec $N-server3 sh -c 'ip link add link eth1 name eth1.50 type vlan id 50; ip link set eth1.50 up; ip address add 10.50.0.13/24 dev eth1.50'
API=$(make -s api-url)
curl -u admin:admin -sS -w '%{http_code}\n' -X PATCH -H "Content-Type: application/yang-data+xml" -d @demo-add-network.xml $API/restconf/data
docker exec $N-server1 ping -c 3 10.50.0.13
curl -u admin:admin -sS -w '%{http_code}\n' -X PATCH -H "Content-Type: application/yang-data+xml" -d @demo-invalid.xml $API/restconf/data
```

The first PATCH answers 204 and server1 reaches server3 within seconds. The
second answers 500 with the reason (StratoWeave answers a refused change with
500, not 400) and the ping still works.
