# DORSI

**DORSI** is a reference implementation of a network automation system built
on [StratoWeave](https://github.com/stratoweave/stratoweave). It turns a short
description of a network into the configuration of every device and applies it.

Today it covers one domain: an **IP fabric for data centers** (3-stage and
5-stage Clos, on Nokia SR Linux, Arista EOS, Cisco NX-OS and Juniper
vJunos-switch, which one fabric can mix).

> **Status: preliminary.** The IP fabric support is new. See
> [IP fabric: what is verified](#ip-fabric-what-is-verified) before relying on
> it.

## Introduction

While DORSI and StratoWeave are closely related, they are two distinct
projects with very different goals:
* **StratoWeave** is a ***platform*** for the development of robust network
orchestration systems based on model-driven declarative transforms. It does the
heavy lifting so you can focus on building automation that makes sense.
* **DORSI** is a **reference implementation** of a StratoWeave system. You
can use it to learn about network automation (development) or use it as a solid
foundation for your own network automation system design.

```mermaid
flowchart TB
  subgraph SW["StratoWeave: platform"]
    direction TB
    NB["Northbound: RESTCONF and Web UI"]
    subgraph D["DORSI: service automation"]
      direction TB
      CFS["CFS: ip-fabric"] --> RFS["RFS: fabric-base-config, fabric-interface, server-port"]
      RFS --> DEV["Device: Nokia SR Linux"]
    end
    SB["Southbound: NETCONF"]
    NB --> CFS
    DEV --> SB
  end
  SB --> NET[("Switches")]
```

DORSI was formerly known as SORESPO.

## Getting started

Head over to our [tutorials](https://www.stratoweave.org/tutorials) to get started with
running DORSI and/or making your first changes to the code in minutes!

The default `stable` branch works with the *stable* Acton release, while
development happens on `main`. See [development](docs/development.md) for how
the two branches relate and how to contribute.

To build and test from a checkout:

```sh
acton build
acton test
```

Use an Acton release that matches the StratoWeave version pinned in
`Build.act`. CI builds `main` with the Acton *tip* release; the stable
release may not compile it yet. The layers and device types
(`dorsi.layers.*`, `dorsi.devices.*`, `dorsi.sysspec`) are derived modules:
`acton build` makes them from the YANG files below `spec/yang/` with
`derive_modules` in `src/dorsi_spec.act`, and writes their source below
`out/derived/src/`. They are not committed.

## Services

### IP fabric

The IP fabric service builds the **underlay** of a data center network as
described in [RFC 7938](https://www.rfc-editor.org/info/rfc7938/): routed
point-to-point links with eBGP on every link and ECMP across all equal paths.
The configuration follows the
[SR Linux fabric tutorial](https://learn.srlinux.dev/tutorials/l2evpn/fabric/).

The Customer Facing Service (CFS) model is `ip-fabric` (see
`spec/yang/cfs/ip-fabric.yang`). A `fabric` has:

| List | Describes |
| --- | --- |
| `switch` | A switch: `name`, `id`, `type`, `role` (`leaf`, `spine` or `super-spine`), and the `pod` and `plane` it belongs to |
| `fabric-link` | A routed link between two tiers: leaf to spine in the same pod, or spine to super-spine in the same plane |
| `server` | A server and how it connects: `single-homed` (one leaf) or `dual-homed` (two leaves), with its links to leaf ports |

You describe the switches, links and servers. DORSI derives everything else
from the switch `id`:

| What | Derived as |
| --- | --- |
| Loopback | `10.0.<id / 256>.<id % 256>` |
| Link addresses | one /31 from `10.100.0.0/16` per (lower switch, lower port) |
| AS number | private 4-byte: one per leaf, one per spine pod and plane, one per super-spine plane |

The addressing limits are a switch `id` up to 511 and a lower port number below
64. On SR Linux every switch gets a hostname, a loopback, a BGP instance with
ECMP, a policy that advertises only the loopbacks, and for every link an
interface with its /31 and an eBGP session. Server-facing leaf ports are enabled
and described. LLDP is enabled globally and on the management, fabric and server
ports. Arista EOS gets the same through OpenConfig, with `ip routing` turned on
and the connected routes redistributed into BGP, of which the policy lets only
the loopbacks out.

Every switch is also registered as a device in DORSI, reached with the lab
credentials of the [`test/`](test/README.md) environments at its
`management-address`, or by its name when it has none. A device type that does
not take its management address from DHCP (all but SR Linux, Arista EOS among
them) keeps it in configuration DORSI manages, so it needs a
`management-address`: DORSI configures it on the management interface and
would otherwise remove it. On Arista EOS the management interface sits in a VRF
of its own, `MGMT`, so that the default route of the management network never
carries fabric traffic when the fabric loses a route. The switch has to start
with Management0 in that VRF (moving it drops the NETCONF session); DORSI keeps
it there, together with `management-gateway`, the default route of the VRF,
which it would otherwise remove too. Set `mock` on a switch to run it against a
simulated device instead of a real one.

The fabric is validated before it is applied: tiers must be adjacent and in the
same pod or plane, a port may be used once, servers connect to leaves and match
their profile, and a five-stage fabric needs a super-spine and a spine in every
plane. An invalid fabric is rejected as a whole with every problem listed.

#### Live state

DORSI also reports the state of the fabric. Every five seconds it polls each
fabric interface on the device: its oper-state and the state of the eBGP session
on it. The CFS lifts the two ends of a link into read-only `state` of the
`fabric-link`, with `link-status` and `bgp-status` each `up`, `down` or
`unknown`. A status is `up` only when both ends are up, `down` if either end is
down, and `unknown` when either end cannot be read. A device that stops
answering does not fail the poll, so an end that has delivered no state for 20
seconds is no longer reported and its links read as `unknown`.

The same poll reads the LLDP neighbor of each fabric interface, which shows
where the cable actually goes. The `fabric-link` state has the neighbor each end
sees and a `cabling-status`: `ok` when an end sees the switch and port the link
describes, `mismatch` when an end sees another one, and `no-neighbor` when the
link is up but no end sees an LLDP neighbor. The Web UI lists these as
*Problems* on its start page, together with links that are down, eBGP
sessions that are down on a working link and switches that DORSI gets no state
from. A session can take up to its connect-retry time (120 seconds by default on
SR Linux) to establish after its link comes up, so the `fabric-link` state has
`bgp-down-seconds`, how long the session has been down on a working link, and
the Web UI only lists a session once it has been down for 120 seconds.

A server link has one end DORSI can read: its leaf port. Its oper-state and
LLDP neighbor become the `state` of the server link. Many servers send no LLDP,
so a server link is only checked when its leaf port sees a neighbor: the system
name must be the server, and the port ID the server port unless it is a MAC
address, which Linux `lldpd` sends by default. A server link that is down is an
error when the server has no working link left, and a warning when a
dual-homed server has only lost its redundancy.

#### EVPN-VXLAN overlay (preliminary)

A `fabric` can have `tenant`s, each with layer 2 `network`s, and a `server`
lists the networks it is `attachment` of, with the VLAN tag it sends each one
with (absent for untagged) and, for reference, its address. DORSI places a
network only on the leaves of its servers, as a MAC-VRF bridged over VXLAN
(`vxlan1`, the VTEP is the loopback). The fabric links have an IP MTU of 9000,
so that a server can send full 1500 byte frames, to which VXLAN adds 50
bytes. EVPN runs on the eBGP sessions of the
underlay: the spines keep and pass on the EVPN routes with their next hop
(`inter-as-vpn`), and updates go out at once (`rapid-update`). A server
attached to the overlay connects over a LAG with LACP when it is dual-homed or
has several ports on a leaf; a dual-homed server is an all-active EVPN
ethernet segment, with the same ESI and LACP system ID on both leaves.

StratoWeave has no allocator yet, so the identifiers are derived from names
with a stable hash, all of them in `src/dorsi/overlay_ids.act` (see
[overlay identifiers](docs/overlay-identifiers.md) for their scope and
limits): the VNI from fabric, tenant and network, the EVI and vxlan-interface
from the VNI, a route target shared by the leaves of a network, a route
distinguisher per leaf (`<VTEP>:<EVI>`, the VTEP being the loopback of the
leaf), the ESI, LACP system ID and admin key from the server and the LAG from
the lowest port of the server on the leaf. A clash rejects the fabric; a
network can then be given its own `vni`. This is a placeholder, not an
allocator: nothing is reserved, and a clash is only found when it happens.

Arista EOS takes the layer 2 overlay too, as a leaf or a spine, so that a
network spans both vendors. EOS bridges in VLANs: a network gets an internal
VLAN of its own (derived from its VNI, 200 to 999, below the VLANs EOS keeps
for routed ports), and the VLAN tag of a server is translated to it on the
port, or the network is the native VLAN of an untagged server. VXLAN, the EVPN
instances and the anycast gateway exist on EOS only in Arista's experimental
YANG models, which dorsi uses besides OpenConfig. The export policy of the
fabric applies to every address family on EOS, so it also lets the EVPN routes
out, and EOS is told to send extended communities, which carry the route
targets. EOS takes an ethernet segment only on a LAG that already exists, not
in the transaction that creates it: the RFS transform of a server LAG first
configures the LAG alone, and adds the segment once its transform actor sees
the LAG on the device. For the layer 3 VNI of a VRF, EOS adds a VLAN
interface of its own (`Vlan4097` and up) to its configuration, and refuses
to have it created or removed: the transform actor of the base configuration
follows these interfaces on the device, and its transform keeps them in the
configuration as EOS has them, so that dorsi never tries to remove them.

A tenant can also have `vrf`s, and a network in a VRF has a `gateway`. The
VRF routes between its networks with symmetric IRB: every leaf of a network
answers on the gateway with the same anycast address and MAC (on `irb0`),
learns the hosts from ARP and advertises them, and an IP-VRF with a layer 3
VNI on the leaves of the VRF exchanges the subnets and host routes as EVPN IP
prefix routes (type 5). The layer 3 VNI comes from a range of its own, apart
from those of the networks. On Arista EOS the gateway is a virtual address
(VARP) on the VLAN interface of the network; DORSI reads no state of a VRF on
EOS yet.

Cisco NX-OS and Juniper vJunos-switch take the overlay too, bridged and
routed, as leaves and as spines. NX-OS bridges a network in the VLAN of its
servers' tag and has no EVPN multihoming on Nexus 9300v, so a server LAG there
is on one leaf only. A vJunos-switch leaf sends its EVPN routes over sessions
between the loopbacks (`overlay-peer`) and bridges in EX style `vlans`. See
[`test/fabric-3stage-mixed-n9kv`](test/fabric-3stage-mixed-n9kv/README.md) and
[`test/fabric-3stage-mixed-vjunos`](test/fabric-3stage-mixed-vjunos/README.md).

Known limits of the overlay on SR Linux 25.3, seen in the labs:

* When a port of an ESI-LAG goes down and only that leaf had learned the MAC
  address of the server, its other leaf knew it only from the EVPN route of
  the first and drops it too. Bridged traffic is flooded to the server in the
  meantime, but routed traffic to it is lost until the MAC address is learned
  again, about 1.2 s. No setting of SR Linux 25.3 keeps the MAC address on
  the other leaf of the segment.
* When a port of an ESI-LAG comes back up, the first frame of the server on it
  is sometimes lost. Holding the port down for 2 s after it comes up (DORSI
  sets this on the ports of server LAGs) made it 2 losses in 30 instead of 8.

DORSI reads the state of the overlay too: on each leaf, the network instance
and EVPN instance of every network and VRF, and the LAG and ethernet segment
of every server attached over one. It is lifted into read-only `state` of the
`network` and `vrf` (a `placement` per leaf) and of the `server` (a `lag` per
leaf). The Web UI lists as *Problems* a network or VRF that is down on a leaf,
a server LAG that is down while its ports are up, which means LACP has not
come up with the server, and an ethernet segment that is down on a LAG that is
up.

On Arista EOS a network is a VLAN, and EOS has no state of its own for an
EVPN instance or for `Vxlan1`. DORSI reads the network as up while its VLAN is
there, and its EVPN instance as up while `Vxlan1` forwards in the VLAN: EOS
takes `Vxlan1` out of the VLAN when it goes down. A server LAG on EOS has its
LAG state only: EOS has no OpenConfig state for an ethernet segment.

#### IP fabric: what is verified

* The generated SR Linux configuration is covered by snapshot tests for a
  3-stage and a 5-stage topology (`src/dorsi/test_fabric.act`), and the
  validation by `src/dorsi/test_fabric_validation.act`. The identifiers of the
  overlay, by their scope, and the separation of underlay and overlay by
  `src/dorsi/test_overlay_ids.act`.
* The 3-stage topology has been run on SR Linux 25.3.2 in
  [`test/fabric-3stage`](test/fabric-3stage/README.md): all eBGP sessions come
  up, ECMP and loopback reachability work.
* A 5-stage fabric of SR Linux and Arista EOS with five switches has been run
  in [`test/fabric-5stage-mixed`](test/fabric-5stage-mixed/README.md): all eBGP
  sessions come up and every loopback is reachable across all five stages.
  [`test/fabric-5stage-mixed-srlss`](test/fabric-5stage-mixed-srlss/README.md)
  runs it with an SR Linux super-spine and two parallel links, on which link
  and switch failures have been tested: traffic moves to the other link
  without loss, and DORSI reports the failures and the recovery.
  The full 5-stage lab ([`test/fabric-5stage`](test/fabric-5stage/README.md))
  has not been deployed: ten SR Linux nodes need much more memory than the
  3-stage lab, which already needs about 9 GB.
* The layer 2 overlay across SR Linux and Arista EOS has been run in
  [`test/fabric-3stage-mixed`](test/fabric-3stage-mixed/README.md)
  (`ip-fabric-overlay.xml`): servers on SR Linux and EOS leaves, one with
  another VLAN tag, reach each other through an SR Linux and an EOS spine.
* The EVPN-VXLAN overlay has been run in
  [`test/fabric-3stage`](test/fabric-3stage/README.md): server1 (on an
  ESI-LAG of leaf1 and leaf2) and server3 (on leaf3) reach each other in
  one network over VXLAN, server2 is routed to them from another network,
  and disabling or enabling a port of an ESI-LAG loses no ping, bridged or
  routed. [`test/fabric-5stage-srl`](test/fabric-5stage-srl/README.md) runs
  the layer 2 overlay through a super-spine, with an ESI-LAG across the pods.
* The overlay on Cisco NX-OS and Juniper vJunos-switch has been run in
  [`test/fabric-3stage-mixed-n9kv`](test/fabric-3stage-mixed-n9kv/README.md)
  and [`test/fabric-3stage-mixed-vjunos`](test/fabric-3stage-mixed-vjunos/README.md),
  bridged, routed and with server LAGs, together with SR Linux.
* All four vendors in one fabric, routed and bridged between every pair of
  leaves, have been run in
  [`test/fabric-3stage-mixed-all`](test/fabric-3stage-mixed-all/README.md).
* Live changes are covered by `src/dorsi/test_changes.act`: a new id of a
  switch, new ports, VNIs, VLAN tags, gateways and VRFs, adding and removing
  the overlay, the routing and server LAGs, and changes that the validation
  rejects. Removing and adding back servers, and a restart of dorsi from its
  database, have been run on the lab of SR Linux, NX-OS and vJunos. Link and
  switch failures have been run in the labs of each vendor.

### Service automation layering

DORSI implements highly abstracted device and service configuration through
layers of automation. It uses two service layers, the Customer Facing Service
(CFS) and the Resource Facing Service (RFS), on top of the device layer.
StratoWeave does not place any limitations on the number of layers that can be
implemented, as few or many as necessary can be used.

```
                        +-------------------------------+
+-----------------------| RESTCONF Northbound Interface |-----------------------+
|                       +-------------------------------+                       |
|               +-----------------------------------------------+               |
|               |    Customer Facing Service (CFS) - Layer 0    |               |
|               +-----------------------------------------------+               |
|               +-----------------------------------------------+               |
|               |    Resource Facing Service (RFS) - Layer 1    |               |
|               +-----------------------------------------------+               |
|               +-----------------------------------------------+               |
|               |                Device - Layer 2               |               |
|               +-----------------------------------------------+               |
|                       +-------------------------------+                       |
+-----------------------|  NETCONF Southbound Interface |-----------------------+
                        +-------------------------------+
```

A *transform* turns the data of one layer into the data of the layer below. For
the fabric, the CFS transform `Fabric` (`src/dorsi/cfs.act`) validates the
fabric and derives the devices and the RFS entries, in parts that each have a
module: the underlay (`underlay.act`: `fabric-base-config` and
`fabric-interface`), the server attachments (`attachment.act`: `server-port`
and `server-lag`) and the overlay (`overlay.act`: `mac-vrf`, `ip-vrf`, and EVPN
on the base configuration), with the identifiers of the overlay from
`overlay_ids.act` and what each device type can do from `platform.act`. The
underlay does not depend on the overlay: the overlay takes the VTEP and AS
numbers from it and adds EVPN to its eBGP sessions. The RFS transforms
(`src/dorsi/rfs.act`) render the entries as device configuration; in the base
configuration, what EVPN adds to the underlay of each vendor is a function of
its own (`_srl_evpn` and the like). State flows the other
way: `FabricInterfaceTransform` polls the device and `FabricTransform` lifts the
result into the `fabric-link` state.

### Vendors

The service stack is designed to be vendor-neutral. One fabric can mix:

| Vendor | Device type | Configured through | Lab |
| --- | --- | --- | --- |
| [Nokia SR Linux](https://www.nokia.com/ip-networks/service-router-linux-NOS/) 25.3.2 | `NokiaSRLinux_25_3_2` | native model | [`test/fabric-3stage`](test/fabric-3stage/README.md) |
| Arista cEOS-lab 4.36.3.2M | `AristaEOS_4_36_3_2M` | OpenConfig and Arista's experimental models, see [`spec/yang/AristaEOS_4_36_3_2M`](spec/yang/AristaEOS_4_36_3_2M/README.md) | [`test/fabric-3stage-mixed`](test/fabric-3stage-mixed/README.md) |
| Cisco Nexus 9300v, NX-OS 10.6(4)M | `CiscoNXOS_10_6_4M` | native model (`Cisco-NX-OS-device`) | [`test/fabric-3stage-mixed-n9kv`](test/fabric-3stage-mixed-n9kv/README.md) |
| Juniper vJunos-switch 24.4R2.23 | `JuniperVJunosSwitch_24_4R2_23` | native Junos model | [`test/fabric-3stage-mixed-vjunos`](test/fabric-3stage-mixed-vjunos/README.md) |

[`test/fabric-3stage-mixed-all`](test/fabric-3stage-mixed-all/README.md) has all
four in one fabric. NX-OS and vJunos-switch are VMs: their labs need an x86_64
host with KVM. dorsi reaches them through its own copy of the StratoWeave
NETCONF adapter (`src/dorsi/netconf_adapter.act`) with fixups for their NETCONF
(`src/dorsi/netconf_fixups.act`).

A device model for Cisco IOS XR is generated as well (`spec/yang/`), but no
service uses it yet. Juniper cRPD was supported up to the underlay and a layer
2 overlay, and removed once vJunos-switch replaced it.

A new vendor needs its models in `spec/yang/` with a filter in
`src/dorsi_spec.act`, a branch in each RFS transform (`src/dorsi/rfs.act`) that
also puts the `management-address` on its management interface, and, if it
takes that address from DHCP, an entry in `DHCP_MANAGEMENT_TYPES`
(`src/dorsi/platform.act`), where the other capabilities of each device type
(BFD, overlay, bridging in VLANs) and its port and LAG names are too.

## Running it

* **Tests:** `acton test`.
* **With mocked devices**, without any containers: add `<mock>true</mock>` to
  every switch of a fabric file (for example `test/fabric-3stage/ip-fabric.xml`)
  and start `out/bin/dorsi --auth.bootstrap-user admin --auth.bootstrap-password admin --http.port 8089 <file>`. The Web UI is on that port
  and RESTCONF under `/restconf`. Every HTTP request and NETCONF session needs
  a login: the two `auth` options make the user `admin` with the password
  `admin` (`curl -u admin:admin`). Users are kept in `/users`, see the
  StratoWeave guide, Users and logins.
* **Labs:** see [test/README.md](test/README.md). Pick a free `WEBUI_PORT` when
  more than one lab runs.

The Web UI is embedded in the `dorsi` binary. Its start page draws the topology
of the fabric with the live link and BGP state. Under *Services* it has editors
for fabric switches, links and servers (of an existing fabric). A new fabric
needs at least two switches and one link at once, so it is created through
RESTCONF or a startup file. `make gen-webui` rebuilds the embedded assets and
needs [bun](https://bun.sh).

## Repository layout

| Path | Contents |
| --- | --- |
| `spec/yang/cfs/`, `spec/yang/rfs/` | The CFS model (`ip-fabric`) and the RFS model |
| `src/dorsi_spec.act` | Makes the layers and device types in the build: which parts of the device models are used |
| `src/dorsi/cfs.act`, `src/dorsi/rfs.act` | The transforms |
| `src/dorsi/underlay.act`, `attachment.act`, `overlay.act` | The parts of the CFS transform: underlay, server attachments, overlay |
| `src/dorsi/overlay_ids.act` | The identifiers of the overlay, derived until StratoWeave has an allocator |
| `src/dorsi/platform.act` | The device types: capabilities and names |
| `out/derived/src/dorsi/` | The derived modules `dorsi.layers.*`, `dorsi.devices.*` and `dorsi.sysspec`, written by `acton build` |
| `snapshots/` | Expected output of the tests |
| `test/` | Lab definitions and their data |
| `webui/` | The Web UI (SvelteKit) |
| `docs/` | Development documentation |
