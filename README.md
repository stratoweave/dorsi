<div align="center">

# DORSI

**A data center fabric from one short description.**<br>
DORSI turns switches, links, servers and tenants into the configuration of every switch, and applies it.

![Acton](https://img.shields.io/badge/Acton-0.32-087a8a)
[![StratoWeave](https://img.shields.io/badge/StratoWeave-fb966ce-4b78b3)](https://github.com/stratoweave/stratoweave/commit/fb966cea6f7e738388d7c703edf1ef55c7481402)
![Vendors](https://img.shields.io/badge/vendors-SR%20Linux%20%C2%B7%20EOS%20%C2%B7%20NX--OS%20%C2%B7%20vJunos-2f9a82)
![Status](https://img.shields.io/badge/status-preliminary-c47a0a)

[Getting started](#getting-started) · [How it works](#how-it-works) · [Underlay](#ip-fabric-the-underlay) · [Overlay](#evpn-vxlan-the-overlay) · [Live state](#live-state) · [Operations](#operations) · [Vendors](#vendors) · [What is verified](#what-is-verified)

</div>

<p align="center">
  <img src="docs/images/readme-fabric.svg" width="880" alt="Lab fabric-3stage: two spines, three leaves and three servers. The underlay connects every leaf to every spine with eBGP; the overlay is a VXLAN tunnel between the VTEPs of the leaves.">
</p>

> [!NOTE]
> **Status: preliminary.** The IP fabric support is new. See [what is verified](#what-is-verified) before relying on it.

DORSI is a **reference implementation** of a network automation system built on [StratoWeave](https://github.com/stratoweave/stratoweave). StratoWeave is the *platform* for orchestration systems built from model-driven, declarative transforms; DORSI is a *system* built on it. Use it to learn network automation development, or as a foundation for your own design. Today it covers one domain: an **IP fabric for data centers**, 3-stage and 5-stage Clos, on Nokia SR Linux, Arista EOS, Cisco NX-OS and Juniper vJunos-switch, which one fabric can mix. DORSI was formerly known as SORESPO.

## At a glance

| You describe | DORSI derives and configures | DORSI watches |
| --- | --- | --- |
| **Switches** with an id and a role, the **links** between the tiers, the **servers** and their ports | Loopbacks, /31 link addresses, AS numbers, eBGP on every link, ECMP, BFD, LLDP | Link, eBGP and LLDP state of every fabric link and server port |
| **Tenants** with networks and VRFs, and which **server** is in which network, with its VLAN tag | VNIs, route targets and distinguishers, VLANs, LAGs and ethernet segments, only on the leaves that need them | Every network, VRF, LAG and ethernet segment on every leaf |

An invalid fabric is rejected as a whole, with every problem listed, before any switch changes.

## Getting started

Head over to the [tutorials](https://www.stratoweave.org/tutorials) to run DORSI or make your first change to the code in minutes. To build and test from a checkout:

```sh
acton build
acton test
```

> [!IMPORTANT]
> Use an Acton release that matches the StratoWeave version pinned in `Build.act`. CI builds `main`, the only branch, with the Acton *tip* release; the *stable* release may not compile it (see [development](docs/development.md)).

**With mocked devices**, without any containers: add `<mock>true</mock>` to every switch of a fabric file (for example `test/fabric-3stage/ip-fabric.xml`) and start

```sh
out/bin/dorsi --auth.bootstrap-user admin --auth.bootstrap-password admin --http.port 8089 test/fabric-3stage/ip-fabric.xml
```

The Web UI is on that port and RESTCONF under `/restconf`. Every HTTP request and NETCONF session needs a login: the two `auth` options make the user `admin` with the password `admin` (`curl -u admin:admin`). Users are kept in `/users`, see the StratoWeave guide, *Users and logins*. Add `--db <path>` to keep the configuration in an LMDB database across restarts.

**On real switches**, in containerlab: see [test/README.md](test/README.md), and pick a free `WEBUI_PORT` when more than one lab runs. A 15-minute walk through the services is in [docs/demo.md](docs/demo.md).

The Web UI is embedded in the `dorsi` binary. Its start page draws the topology of the fabric with the live link and BGP state; under *Services* it has editors for fabric switches, links and servers of an existing fabric. A new fabric needs at least two switches and one link at once, so it is created through RESTCONF or a startup file. `make gen-webui` rebuilds the embedded assets and needs [bun](https://bun.sh).

## How it works

<p align="center">
  <img src="docs/images/readme-layers.svg" width="880" alt="The CFS has three parts, underlay, attachment and overlay. Each makes its own RFS entries, which every vendor renders and StratoWeave merges into one configuration per switch, sent over NETCONF.">
</p>

DORSI configures through layers. The **Customer Facing Service** (CFS, layer 0) is the model you write, `ip-fabric`. A *transform* turns it into **Resource Facing Service** entries (RFS, layer 1), one set per switch. RFS transforms render those as the configuration of each **device** (layer 2), which StratoWeave merges per switch and sends over NETCONF. RESTCONF and the Web UI are the northbound interface. StratoWeave places no limit on the number of layers.

The CFS transform `Fabric` validates the fabric, then runs three parts in order:

| Part | Module | Makes | Holds |
| --- | --- | --- | --- |
| Underlay | `src/dorsi/underlay.act` | `fabric-base-config`, `fabric-interface` | Switches, loopbacks (the VTEPs), AS numbers, /31 links, eBGP, ECMP |
| Attachment | `src/dorsi/attachment.act` | `server-port`, `server-lag` | Server ports, LAGs and ethernet segments |
| Overlay | `src/dorsi/overlay.act` | `fabric-evpn`, `mac-vrf`, `ip-vrf` | Placement and validation of tenants, networks and VRFs, and EVPN on the switches |

All three use `platform.act`, what each device type can do and how it names things, and the overlay takes its identifiers from `overlay_ids.act`. **The underlay never depends on the overlay.** The overlay reads the VTEP and AS numbers of the underlay and adds EVPN to its eBGP sessions in an RFS entry of its own, `fabric-evpn`, next to the base configuration of each switch.

State flows the other way: the RFS transform actors poll the devices, and `FabricTransform` lifts their state into the read-only `state` of the fabric (see [live state](#live-state)).

## IP fabric: the underlay

The IP fabric is the **underlay** of a data center network as [RFC 7938](https://www.rfc-editor.org/info/rfc7938/) describes it: routed point-to-point links, eBGP on every link and ECMP across all equal paths. The configuration follows the [SR Linux fabric tutorial](https://learn.srlinux.dev/tutorials/l2evpn/fabric/). The CFS model is `ip-fabric` (`spec/yang/cfs/ip-fabric.yang`); a `fabric` has:

| List | Describes |
| --- | --- |
| `switch` | A switch: `name`, `id`, `type`, `role` (`leaf`, `spine` or `super-spine`), and the `pod` and `plane` it belongs to |
| `fabric-link` | A routed link between two tiers: leaf to spine in the same pod, or spine to super-spine in the same plane |
| `server` | A server and how it connects: `single-homed` (one leaf) or `dual-homed` (two leaves), with its links to leaf ports |

You describe the switches, links and servers. DORSI derives everything else from the switch `id`:

| What | Derived as | Limit |
| --- | --- | --- |
| Loopback, also the VTEP of a leaf | `10.0.<id / 256>.<id % 256>` | `id` up to 511 |
| Link addresses | one /31 from `10.100.0.0/16` per (lower switch, lower port) | lower port number below 64 |
| AS number | private 4-byte: one per leaf, one per spine pod and plane, one per super-spine plane | pod and plane names end in distinct numbers |

**What every switch gets.** On SR Linux: a hostname, a loopback, a BGP instance with ECMP, a policy that advertises only the loopbacks, and for every link an interface with its /31 (IP MTU 9000) and an eBGP session, with BFD when both ends support it. Server-facing leaf ports are enabled and described. LLDP is on globally and on the management, fabric and server ports. Arista EOS gets the same through OpenConfig, with `ip routing` turned on and the connected routes redistributed into BGP, of which the policy lets only the loopbacks out. NX-OS and vJunos-switch get the equivalent in their native models.

**Validation.** Before anything is applied, DORSI checks that:

- tiers are adjacent and in the same pod or plane;
- a port is used once and is named as the device type names its ports;
- servers connect to leaves and match their profile;
- a five-stage fabric has a super-spine and a spine in every plane;
- switch ids and the derived AS numbers are unique.

An invalid fabric is rejected as a whole with every problem listed.

<details>
<summary><b>Devices, credentials and management addresses</b></summary>

Every switch is also registered as a device in DORSI, reached with the lab credentials of the [`test/`](test/README.md) environments at its `management-address`, or by its name when it has none. The lab fabric files give the SR Linux switches one too, the address their lab pins, so that DORSI lists every switch by its address.

A device type that does not take its management address from DHCP (all but SR Linux, Arista EOS among them) keeps it in configuration DORSI manages. It therefore needs a `management-address`: DORSI configures it on the management interface and would otherwise remove it.

On Arista EOS the management interface sits in a VRF of its own, `MGMT`, so that the default route of the management network never carries fabric traffic when the fabric loses a route. The switch has to start with Management0 in that VRF (moving it drops the NETCONF session). DORSI keeps it there, together with `management-gateway`, the default route of the VRF, which it would otherwise remove too.

Set `mock` on a switch to run it against a simulated device instead of a real one.

</details>

## EVPN-VXLAN: the overlay

A `fabric` can have `tenant`s, each with layer 2 `network`s and routed `vrf`s. A `server` lists the networks it is an `attachment` of, with the VLAN tag it sends each one with (absent for untagged) and, for reference, its address. **A network is placed only on the leaves of its servers, a VRF only on the leaves of its routed networks.**

| Requirement | How DORSI meets it |
| --- | --- |
| **Underlay and overlay apart** | EVPN is another address family on the eBGP sessions of the fabric links (MP-eBGP between the tiers). Spines keep the next hop, the VTEP that sent the route (`inter-as-vpn`), and updates go out at once (`rapid-update`). The VTEP is the loopback of the leaf. The fabric links have an IP MTU of 9000, so a server can send full 1500-byte frames, to which VXLAN adds 50 bytes. |
| **Bridging** ([RFC 8365](https://www.rfc-editor.org/rfc/rfc8365.html)) | A MAC-VRF per network on each of its leaves, bridged over VXLAN (`vxlan1`), with MAC/IP routes (type 2), inclusive multicast routes (type 3) and ingress replication. |
| **Routing** ([RFC 9135](https://www.rfc-editor.org/rfc/rfc9135.html), [RFC 9136](https://www.rfc-editor.org/rfc/rfc9136.html)) | A network in a VRF has a `gateway`. Symmetric IRB: every leaf of the network answers on the gateway with the same anycast address and MAC, learns the hosts from ARP and advertises them. An IP-VRF with a layer 3 VNI exchanges subnets and host routes as IP prefix routes (type 5). |
| **Server attachments** ([RFC 8365 §8](https://www.rfc-editor.org/rfc/rfc8365.html#section-8)) | The VLAN tag of each server is honored, apart from the VLAN the switch bridges in (on NX-OS the tag is that VLAN). A server connects over a LAG with LACP when dual-homed or with several ports on a leaf. A dual-homed server is an all-active ethernet segment with the same ESI and LACP system ID on both leaves. |

### Identifiers

> [!WARNING]
> StratoWeave has no resource allocator yet, so the identifiers of the overlay are **derived** from names with a stable hash, all of them in `src/dorsi/overlay_ids.act`. This is a placeholder, not an allocator: nothing is reserved, and a clash is only found when it happens. A clash rejects the fabric; a network or VRF can then be given its own `vni` or internal `vlan`, and a dual-homed server its own `esi`. Scope, checks and limits: [docs/overlay-identifiers.md](docs/overlay-identifiers.md).

| Identifier | From | Unique in |
| --- | --- | --- |
| L2 VNI | fabric, tenant and network | fabric |
| L3 VNI | fabric, tenant and VRF, from a range apart from the L2 VNIs | fabric |
| EVI and vxlan-interface | the VNI | fabric |
| Route target | the VNI, shared by the leaves of a network or VRF | network or VRF |
| Route distinguisher | `<VTEP>:<EVI>` | leaf and network or VRF |
| ESI | the server | fabric |
| LACP system ID and admin key | the server, shared by both leaves of a dual-homed server | server |
| LAG | the lowest port of the server on the leaf | leaf |

<details>
<summary><b>Arista EOS</b>: VLANs, experimental models, ethernet segments in two steps</summary>

Arista EOS takes the overlay as a leaf or a spine, so that a network spans vendors. EOS bridges in VLANs: a network gets an internal VLAN of its own (derived from its VNI, 200 to 999, below the VLANs EOS keeps for routed ports). The VLAN tag of a server is translated to it on the port, or the network is the native VLAN of an untagged server.

VXLAN, the EVPN instances and the anycast gateway exist on EOS only in Arista's experimental YANG models, which DORSI uses besides OpenConfig. The export policy of the fabric applies to every address family on EOS, so it also lets the EVPN routes out, and EOS is told to send extended communities, which carry the route targets. The gateway is a virtual address (VARP) on the VLAN interface of the network.

EOS takes an ethernet segment only on a LAG that already exists, not in the transaction that creates it. The RFS transform of a server LAG first configures the LAG alone, and adds the segment once its transform actor sees the LAG on the device.

For the layer 3 VNI of a VRF, EOS adds a VLAN interface of its own (`Vlan4097` and up) and refuses to have it created or removed. The transform actor of the base configuration follows these interfaces on the device, and its transform keeps them as EOS has them, so that DORSI never tries to remove them.

</details>

<details>
<summary><b>Cisco NX-OS and Juniper vJunos-switch</b></summary>

Both take the overlay bridged and routed, as leaves and as spines.

- **NX-OS** bridges a network in the VLAN of its servers' tag. It has no EVPN multihoming on Nexus 9300v, so a server LAG there is on one leaf only.
- **vJunos-switch** sends its EVPN routes from a leaf over sessions between the loopbacks (`overlay-peer`) and bridges in EX-style `vlans`.

See [`test/fabric-3stage-mixed-n9kv`](test/fabric-3stage-mixed-n9kv/README.md) and [`test/fabric-3stage-mixed-vjunos`](test/fabric-3stage-mixed-vjunos/README.md).

</details>

> [!CAUTION]
> **Known limits on SR Linux 25.3**, seen in the labs:
>
> - When a port of an ESI-LAG goes down and only that leaf had learned the MAC address of the server, its other leaf knew it only from the EVPN route of the first and drops it too. Bridged traffic is flooded to the server meanwhile, but routed traffic to it is lost until the MAC address is learned again, about 1.2 s. No setting of SR Linux 25.3 keeps the MAC address on the other leaf of the segment.
> - When a port of an ESI-LAG comes back up, the first frame of the server on it is sometimes lost. Holding the port down for 2 s after it comes up (DORSI sets this on the ports of server LAGs) made it 2 losses in 30 instead of 8.

## Live state

Every five seconds DORSI polls each switch and lifts what it reads into read-only `state` of the fabric. The Web UI lists the trouble as *Problems* on its start page.

| Object | State | Listed as a problem when |
| --- | --- | --- |
| `fabric-link` | `link-status`, `bgp-status`, `bgp-down-seconds`, `cabling-status`, the LLDP neighbor of each end | a link is down; an eBGP session has been down for 120 s on a working link; the cable goes elsewhere |
| `server` link | `link-status`, `cabling-status`, the LLDP neighbor of the leaf port | the server has no working link left (error) or a dual-homed server lost its redundancy (warning) |
| `network`, `vrf` | a `placement` per leaf: `oper-status`, `evpn-status` | it is down on a leaf |
| `server` | a `lag` per leaf: `oper-status`, `es-status` | a LAG is down while its ports are up (LACP has not come up), or a segment is down on a LAG that is up |
| switch | `config-drift`: changes made outside DORSI | DORSI gets no state from it; its configuration was changed outside DORSI |

<details>
<summary><b>How the state is combined</b></summary>

- **Two ends.** A status is `up` only when both ends are up, `down` if either end is down, and `unknown` when either end cannot be read. A device that stops answering does not fail the poll: an end that has delivered no state for 20 seconds is no longer reported, and its links read as `unknown`.
- **Cabling.** The LLDP neighbor of each fabric interface shows where the cable actually goes. `cabling-status` is `ok` when an end sees the switch and port the link describes, `mismatch` when an end sees another one, and `no-neighbor` when the link is up but no end sees an LLDP neighbor.
- **eBGP.** A session can take up to its connect-retry time (120 seconds by default on SR Linux) to establish after its link comes up. So `bgp-down-seconds` says how long the session has been down on a working link, and the Web UI only lists a session once it has been down for 120 seconds.
- **Servers.** Many servers send no LLDP, so a server link is only checked when its leaf port sees a neighbor. The system name must be the server, and the port ID the server port unless it is a MAC address, which Linux `lldpd` sends by default.
- **Overlay.** On each leaf DORSI reads the network instance and EVPN instance of every network and VRF, and the LAG and ethernet segment of every server attached over one.
- **Arista EOS.** A network is a VLAN, and EOS has no state of its own for an EVPN instance or for `Vxlan1`. DORSI reads the network as up while its VLAN is there, and its EVPN instance as up while `Vxlan1` forwards in the VLAN: EOS takes `Vxlan1` out of the VLAN when it goes down. A server LAG on EOS has its LAG state only, as EOS has no OpenConfig state for an ethernet segment, and DORSI reads no state of a VRF on EOS yet.

</details>

## Operations

What the Web UI and the model offer to run a fabric, beyond its live state:

| Feature | Where | What it does |
| --- | --- | --- |
| **Configuration drift** | `fabric/config-check-interval` (default 60 s), `switch/state/config-drift` | Reads the configuration of every switch and compares it with what DORSI sent. A change made by hand is counted, listed as a problem with its paths, and undone. |
| **Maintenance** | `switch/maintenance` | Drains a switch before planned work: it prepends its AS number three times to what it advertises, and a leaf shuts its ports to dual-homed servers, which go on over their other leaf. Its problems are shown apart, as expected. |
| **Event history** | `fabric/state/event` | The last 500 changes of the state of links, sessions, networks and LAGs, with time and old and new status. The Web UI flags a link that changes four times in ten minutes as flapping. |
| **Impact** | Web UI, *Fabric Health* | What the failures take away: the uplinks a leaf keeps, the spines the fabric is on, the servers and networks cut off. |
| **Check fabric** | Web UI button | One report of what DORSI sees: every switch answering and configured, every link, session, cable, server link, network, VRF and LAG. It sends no traffic. |

## Vendors

The service stack is vendor-neutral, and one fabric can mix vendors.

| | Nokia SR Linux | Arista EOS | Cisco NX-OS | Juniper vJunos-switch |
| --- | :---: | :---: | :---: | :---: |
| Version | 25.3.2 | cEOS-lab 4.36.3.2M | Nexus 9300v 10.6(4)M | 24.4R2.23 |
| Device type | `NokiaSRLinux_25_3_2` | `AristaEOS_4_36_3_2M` | `CiscoNXOS_10_6_4M` | `JuniperVJunosSwitch_24_4R2_23` |
| Configured through | native model | OpenConfig + Arista experimental ([details](spec/yang/AristaEOS_4_36_3_2M/README.md)) | native model | native Junos model |
| Underlay: eBGP, ECMP | ✅ | ✅ | ✅ | ✅ |
| BFD on fabric links | ✅ | ✅ | ➖ sends no BFD, short BGP timers | ✅ |
| Bridged overlay | ✅ | ✅ | ✅ | ✅ |
| Routed overlay | ✅ | ✅ | ✅ | ✅ |
| Dual-homed servers (all-active ESI) | ✅ | ✅ | ➖ LAG on one leaf | ✅ |
| Several VLAN tags for one network on a leaf | ✅ | ✅ | ➖ one tag per network on a leaf | ✅ |
| Lab | [`fabric-3stage`](test/fabric-3stage/README.md) | [`fabric-3stage-mixed`](test/fabric-3stage-mixed/README.md) | [`fabric-3stage-mixed-n9kv`](test/fabric-3stage-mixed-n9kv/README.md) | [`fabric-3stage-mixed-vjunos`](test/fabric-3stage-mixed-vjunos/README.md) |

[`test/fabric-3stage-mixed-all`](test/fabric-3stage-mixed-all/README.md) has all four in one fabric. NX-OS and vJunos-switch are VMs: their labs need an x86_64 host with KVM. DORSI reaches them through its own copy of the StratoWeave NETCONF adapter (`src/dorsi/netconf_adapter.act`), with fixups for their NETCONF (`src/dorsi/netconf_fixups.act`). DORSI configures switches only: every role of the fabric, leaf, spine and super-spine, is a switch.

<details>
<summary><b>Adding a vendor</b></summary>

1. Put its models in `spec/yang/` with a filter in `src/dorsi_spec.act`.
2. Add its capabilities and port and LAG names to `src/dorsi/platform.act`, and to `DHCP_MANAGEMENT_TYPES` there if it takes its management address from DHCP.
3. Add a branch to each RFS transform in `src/dorsi/rfs.act`, `FabricEvpn` included. The base configuration also puts the `management-address` on its management interface.

</details>

## What is verified

| Area | Where | Result |
| --- | --- | --- |
| Generated configuration | `src/dorsi/test_fabric.act` | Snapshots of the configuration of every device in 18 fabrics, 3-stage and 5-stage, every vendor |
| Validation | `src/dorsi/test_fabric_validation.act` | The checks, each with a fabric that breaks it |
| Identifiers, underlay and overlay apart | `src/dorsi/test_overlay_ids.act` | Deterministic; unique in their scope; no EVPN without tenants; the overlay changes nothing of the underlay |
| Live changes | `src/dorsi/test_changes.act` | A new switch id, new ports, VNIs, VLAN tags, gateways and VRFs; adding and removing the overlay, routing and server LAGs; changes the validation rejects |
| Underlay, 3-stage | [`fabric-3stage`](test/fabric-3stage/README.md) | SR Linux 25.3.2: all eBGP sessions up, ECMP and loopback reachability |
| Underlay, 5-stage | [`fabric-5stage-mixed`](test/fabric-5stage-mixed/README.md), [`fabric-5stage-mixed-srlss`](test/fabric-5stage-mixed-srlss/README.md) | SR Linux and EOS, five switches: every loopback reachable across five stages. Link and switch failures: traffic moves to the other link without loss, and DORSI reports failure and recovery |
| Overlay, bridged and routed | [`fabric-3stage`](test/fabric-3stage/README.md) | Bridged over VXLAN and routed between networks; disabling or enabling a port of an ESI-LAG loses no ping |
| Overlay through a super-spine | [`fabric-5stage-srl`](test/fabric-5stage-srl/README.md) | Layer 2 overlay with an ESI-LAG across the pods |
| Full 5-stage | [`fabric-5stage`](test/fabric-5stage/README.md) | Ten SR Linux switches on an x86_64 lab host: every leaf reaches every loopback, all BGP sessions up, the layer 2 overlay across both pods with an ESI-LAG spanning them; BFD brings the outage of a hung spine or super-spine under 5 s |
| Mixed vendors | [`fabric-3stage-mixed`](test/fabric-3stage-mixed/README.md), [`-n9kv`](test/fabric-3stage-mixed-n9kv/README.md), [`-vjunos`](test/fabric-3stage-mixed-vjunos/README.md), [`-all`](test/fabric-3stage-mixed-all/README.md) | Bridged, routed and with server LAGs; all four vendors routed and bridged between every pair of leaves |
| Operations | labs of SR Linux, NX-OS and vJunos | Removing and adding back servers; a restart from the database; link and switch failures on each vendor |
| CI | [`lab-test.yml`](.github/workflows/lab-test.yml), every push and every day on the newest Acton and StratoWeave | The SR Linux labs `fabric-3stage` and `fabric-5stage-srl` on x86_64 and aarch64: overlay, NETCONF and RESTCONF, a refused change, a restart of DORSI under traffic. On every push also `fabric-3stage-mixed` (SR Linux and Arista cEOS, private image), the same checks |

## Repository layout

| Path | Contents |
| --- | --- |
| `spec/yang/cfs/`, `spec/yang/rfs/` | The CFS model (`ip-fabric`) and the RFS model |
| `src/dorsi/cfs.act` | The CFS transform `Fabric`, validation and the state lift |
| `src/dorsi/underlay.act`, `attachment.act`, `overlay.act` | The three parts of the CFS transform |
| `src/dorsi/overlay_ids.act` | The identifiers of the overlay, derived until StratoWeave has an allocator |
| `src/dorsi/platform.act` | The device types: capabilities and names |
| `src/dorsi/rfs.act` | The RFS transforms, per vendor, and the polling of state |
| `src/dorsi_spec.act` | Makes the layers and device types in the build: which parts of the device models are used |
| `out/derived/src/dorsi/` | The derived modules `dorsi.layers.*`, `dorsi.devices.*` and `dorsi.sysspec`, written by `acton build` from `spec/yang/` and not committed |
| `snapshots/` | Expected output of the tests |
| `test/` | Lab definitions and their data |
| `webui/` | The Web UI (SvelteKit) |
| `docs/` | [Development](docs/development.md), the [demo](docs/demo.md), the [overlay identifiers](docs/overlay-identifiers.md) |
