# DORSI

The Data center ORchestration Sample for IP fabrics (DORSI) is a network
automation system for data center fabrics, built on
[StratoWeave](https://github.com/stratoweave/stratoweave).

StratoWeave is a platform for network orchestration systems built from
model-driven, declarative transforms. DORSI is a reference implementation of
such a system: use it to learn network automation development, or as a
starting point for your own design.

## Getting started

The [tutorials](https://www.stratoweave.org/tutorials) take you from running
DORSI to your first change to the code. To build and test from a checkout:

```sh
acton build
acton test
```

Development happens on `main`. The `stable` branch is the newest commit of
`main` that passed CI and also builds with the newest Acton release. Build with the Acton release that the StratoWeave
pinned in `Build.act` (now the v26.12 release) needs; see [docs/development.md](docs/development.md).

To try it without switches, set `<mock>true</mock>` on every switch of a fabric
file, for example `test/fabric-3stage/ip-fabric.xml`, and run:

```sh
out/bin/dorsi --auth.bootstrap-user admin --auth.bootstrap-password admin \
  --http.port 8089 test/fabric-3stage/ip-fabric.xml
```

The web UI is then on http://localhost:8089 and RESTCONF under `/restconf`,
both with the user `admin` and the password `admin`. Add `--db <path>` to keep
the configuration across restarts.

To run it against real switches in containerlab, see
[test/README.md](test/README.md). [docs/demo.md](docs/demo.md) is a 15-minute
walk through the services.

## What it does

DORSI configures an IP fabric: a 3-stage or 5-stage Clos of leaf, spine and
super-spine switches, with an EVPN-VXLAN overlay for the tenants.

You describe the switches with an id and a role, the links between them, the
servers and their ports, and the tenants with their networks and VRFs. DORSI
derives the rest: loopbacks, link addresses, AS numbers, eBGP on every link
with BFD where the switch has it, VNIs, route targets, VLANs, and the LAGs and
ethernet segments of dual-homed servers. It checks the whole fabric before it changes any switch,
and rejects an invalid one with every problem listed.

It then keeps the fabric as described. It reads the state of every link, BGP
session, LLDP neighbor, network and LAG back from the switches, undoes changes
made by hand on a switch, and can drain a switch for maintenance. The web UI
draws the fabric with this state and lists its problems.

Configuration goes through layers of transforms:

```
        RESTCONF, web UI
               |
  +---------------------------+
  |  CFS: ip-fabric           |   the fabric as you describe it
  +---------------------------+
  +---------------------------+
  |  RFS: per switch          |   base config, interfaces, EVPN,
  |                           |   MAC-VRFs, IP-VRFs, server ports
  +---------------------------+
  +---------------------------+
  |  Device: per vendor       |   the native or OpenConfig model
  +---------------------------+
               |
            NETCONF
```

## Vendors

* Nokia SR Linux 25.3.2
* Arista EOS, cEOS-lab 4.36.3.2M
* Cisco NX-OS, Nexus 9300v 10.6(4)M
* Juniper vJunos-switch 24.4R2.23

One fabric can mix them. NX-OS on the Nexus 9300v has no EVPN multihoming, so
a server LAG there is on one leaf only. [docs/fabric.md](docs/fabric.md#vendors)
lists what each vendor supports.

## Status

The IP fabric support is new and still changes. StratoWeave has no resource
allocator yet, so DORSI derives the identifiers of the overlay from names; see
[docs/overlay-identifiers.md](docs/overlay-identifiers.md).

## Documentation

* [docs/fabric.md](docs/fabric.md): the model, what DORSI derives and checks,
  the state it reads, vendor details and what has been tested
* [docs/overlay-identifiers.md](docs/overlay-identifiers.md): VNIs, route
  targets and ESIs
* [docs/development.md](docs/development.md): branches, Acton versions and CI
* [test/README.md](test/README.md): the containerlab labs
* [webui/README.md](webui/README.md): the web UI
