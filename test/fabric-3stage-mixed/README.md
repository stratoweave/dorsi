# Fabric 3-stage, mixed vendors

The [fabric-3stage](../fabric-3stage/README.md) lab with two of its switches
replaced by Arista cEOS: three leaves, each connected to both of the two
spines, with every kind of link: Nokia–Arista in both directions (leaf1 and
leaf2 to spine2, leaf3 to spine1) and Arista–Arista (leaf3 to spine2).

| Switch | Vendor | Type |
|---|---|---|
| leaf1, leaf2, spine1 | Nokia SR Linux 25.3.2 | `NokiaSRLinux_25_3_2` |
| leaf3, spine2 | Arista cEOS-lab 4.36.3.2M | `AristaEOS_4_36_3_2M` |

The fabric is described in `ip-fabric.xml`. cEOS names its ports `EthernetN`
(the container interface `ethN`), SR Linux `ethernet-1/N`.

## Management addresses

The lab pins its management addresses in `172.31.36.0/24`, outside the
`172.16.0.0/12` networks containerlab picks for other labs: leaf1 to leaf3 are
`.11` to `.13`, spine1 and spine2 `.21` and `.22`, the servers `.31` to `.33`
and sweave `.10`. cEOS keeps its management address in configuration that dorsi
manages, so the cEOS switches carry theirs as `management-address` in
`ip-fabric.xml`; without it dorsi would remove the address from Management0 and
lose the switch. SR Linux takes its address from DHCP and needs none, but the
SR Linux switches carry theirs as well, so that dorsi connects to and lists
every switch by its address. dorsi does not configure it on SR Linux, so it
must match the address pinned in `fabric-3stage-mixed.clab.yml`.

On cEOS, Management0 and the NETCONF server are in the VRF `MGMT`
(`ceos-startup.partial.cfg`), apart from the fabric routes. Otherwise the
default route of the management network would be in the fabric's routing table
and carry fabric traffic whenever the fabric loses a route. The switches start
in that VRF, as moving Management0 there would cut off dorsi; dorsi keeps it,
and sets the VRF's default route from `management-gateway`.

## Links

| Lower switch | Port | Upper switch | Port |
|---|---|---|---|
| leaf1 | `ethernet-1/49` | spine1 | `ethernet-1/1` |
| leaf1 | `ethernet-1/50` | spine2 | `Ethernet1` |
| leaf2 | `ethernet-1/49` | spine1 | `ethernet-1/2` |
| leaf2 | `ethernet-1/50` | spine2 | `Ethernet2` |
| leaf3 | `Ethernet49` | spine1 | `ethernet-1/3` |
| leaf3 | `Ethernet50` | spine2 | `Ethernet3` |

## Servers

| Server | Profile | Leaf | Port | Server port |
|---|---|---|---|---|
| server1 | dual-homed | leaf1 | `ethernet-1/1` | `eth1` |
| server1 | dual-homed | leaf2 | `ethernet-1/1` | `eth2` |
| server2 | dual-homed | leaf2 | `ethernet-1/2` | `eth1` |
| server2 | dual-homed | leaf3 | `Ethernet1` | `eth2` |
| server3 | single-homed | leaf3 | `Ethernet2` | `eth1` |

## Status

The topology and data match the `fabric_three_stage_mixed` transform test
(`src/dorsi/test_fabric.act`). The lab has been deployed with `ip-fabric.xml`:
all eBGP sessions come up, Nokia–Arista and Arista–Arista, ECMP and loopback
reachability work, and dorsi reports every fabric link up with its BGP session
up and its cabling ok, read over LLDP from both vendors. The management
addresses of the cEOS switches stay in place.

## Overlay

`ip-fabric-overlay.xml` is the same fabric with an EVPN-VXLAN overlay across
the vendors, layer 2 only, and server2 single-homed to leaf3 for it. Network `t1/web` joins:

| Server | Leaf side | VLAN | Address |
|---|---|---|---|
| server1 | `lag1` on leaf1 and leaf2 (SR Linux, ESI-LAG) | 10 | 10.10.10.11/24 |
| server2 | `Ethernet1` on leaf3 (EOS) | untagged | 10.10.10.12/24 |
| server3 | `Ethernet2` on leaf3 (EOS) | 30 | 10.10.10.13/24 |

On leaf3 the network is VLAN 768 inside the switch: server3's tag 30 is
translated to it, server2 has it as its native VLAN. Run dorsi with
`ip-fabric-overlay.xml` instead of `ip-fabric.xml` (`make copy
CONFIG=ip-fabric-overlay.xml`), then `make check-overlay` pings between all
three servers, also with full 1500 byte frames, and fails on any lost or
duplicated reply. It has passed.

DORSI reports the network up on all three leaves, with its EVPN instance up.
Shutting `Vxlan1` on leaf3 turns the EVPN instance of the network on leaf3
down in its state, and `no shutdown` brings it back. With server3 moved to a
LAG of `Ethernet1` and `Ethernet2` on leaf3, the LAG reads down while the
server does not run LACP, and up once it bonds its port with LACP.

With the overlay, two files change the running fabric, as in steps 4 and 5 of
[docs/demo.md](../../docs/demo.md): `demo-add-network.xml` adds network
`t2/backup` for server1 (VLAN 20, 10.20.0.11/24 on its LAG `bond0`) and
server3 (VLAN 40, 10.20.0.13/24 on `eth1`), and `demo-invalid.xml` puts that
network on VLAN 10 of server1, which `t1/web` uses, so dorsi refuses it as a
whole. Add the VLAN interfaces on the servers first, as `check-api` in
[fabric-3stage](../fabric-3stage/Makefile) does.

## The cEOS image

cEOS-lab is not in a public registry. The labs take it from the private
package `ghcr.io/stratoweave/ceos:4.36.3.2M` (amd64 and arm64, made from the
arista.com files below), as `${IMAGE_PATH}ceos:4.36.3.2M` with `IMAGE_PATH`
from `../common/clab.mk`. With access to the package, log in once and pull
it (containerlab, in its container, cannot read credentials kept in the macOS
keychain, so pull it yourself rather than leave it to `make start`):

```sh
gh auth refresh -s read:packages     # if the gh token lacks it
gh auth token | docker login ghcr.io -u <github-user> --password-stdin
docker pull ghcr.io/stratoweave/ceos:4.36.3.2M
```

Without access, download it from
[arista.com](https://www.arista.com/en/support/software-download) (a free
account is enough): EOS → 4.36 → `EOS-4.36.3.2M` → cEOS-lab, the file
`cEOSarm-lab-4.36.3.2M.tar.xz` for ARM64 (Apple Silicon) or
`cEOS64-lab-4.36.3.2M.tar.xz` for x86_64, and check it against its
`.sha512sum`. Import it without the registry prefix and run the lab with
`IMAGE_PATH=`:

```sh
docker import cEOSarm-lab-4.36.3.2M.tar.xz ceos:4.36.3.2M
IMAGE_PATH= make start
```

If the Docker daemon has no `xz` (`exec: "xz": executable file not found`),
decompress on the host instead: `xz -dc <file> | docker import - ceos:4.36.3.2M`.

`ceos-startup.partial.cfg` is merged into the default configuration
containerlab generates for cEOS. It adds the `clab` user that the SR Linux
nodes have and turns on NETCONF on port 830.

## Running it

```sh
WEBUI_PORT=3200 CI=true make start
```

and once the switches have booted (cEOS answers `show management api netconf`
with "running", SR Linux takes longer):

```sh
make -C ../.. build-linux-aarch64   # or build-linux-x86_64
docker cp ../../out/bin/dorsi dorsi-fabric-3stage-mixed-sweave:/dorsi
docker cp ip-fabric.xml dorsi-fabric-3stage-mixed-sweave:/ip-fabric.xml
docker exec -d dorsi-fabric-3stage-mixed-sweave sh -c '/dorsi --auth.bootstrap-user admin --auth.bootstrap-password admin ip-fabric.xml > /dorsi.log 2>&1'
```

Stop other labs first: three SR Linux nodes and two cEOS nodes need most of
the memory the fabric-3stage lab does.

## BFD

1 s x 3 on every link, SR Linux to EOS too. Verified 2026-11-30 on the ARM lab: all
sessions seen were up, `make check-overlay` passes, and 300 quiet pings lose none with
no BFD transition. Pausing spine2 (EOS) for 30 s costs at most 2.8 s. Pausing spine1
(SR Linux) cost nothing, as no flow of the test crossed it.
