# Demo: fabric services

A walk through the overlay services of DORSI on the SR Linux lab
`test/fabric-3stage`: three leaves, two spines and three servers. It takes about 15
minutes. You need Docker, a built `out/bin/dorsi` for Linux (`make build-linux-x86_64`
or `make build-linux-aarch64`) and the images `ghcr.io/nokia/srlinux:25.3.2` and
`ghcr.io/srl-labs/network-multitool`. Run every command in `test/fabric-3stage`.

## 1. Start the lab and configure the fabric

```sh
make start CI=1 INTERACTIVE=
sleep 30
make copy CI=1 INTERACTIVE=
docker exec -d dorsi-fabric-3stage-sweave sh -c "/dorsi --auth.bootstrap-user admin --auth.bootstrap-password admin ip-fabric.xml > /dorsi.log 2>&1"
sleep 60
```

`ip-fabric.xml` describes the switches, links and servers, and tenant `t1` with two
networks in VRF `main`: `web` (server1 and server3, VLAN 10) and `db` (server2,
untagged). It holds no switch configuration: dorsi derives addresses, AS numbers, VNIs,
route targets and the ethernet segments from it.

## 2. Bridging and routing

```sh
make check-overlay
```

server1 reaches server3 in `web` over VXLAN, and server2 in `db` through the anycast
gateway. If a check fails on a duplicated reply, run it again: until a leaf has learned
a server on two leaves, both can deliver a frame to it (RFC 8365, section 8.3.3). The
first routed ping can also lose one reply.

## 3. What dorsi put where

```sh
API=$(make -s api-url)
curl -u admin:admin -sS -H "Accept: application/yang-data+json" $API/restconf/data/ip-fabric:ip-fabric | python3 -m json.tool | grep -A14 '"placement"'
docker exec dorsi-fabric-3stage-leaf1 sr_cli "show network-instance summary"
docker exec dorsi-fabric-3stage-leaf1 sr_cli "show system network-instance ethernet-segments"
```

`web` is on all three leaves and `db` on leaf2 and leaf3 only, the leaves of its
servers. server1 is dual-homed: leaf1 and leaf2 share an ethernet segment.

## 4. Add a service to the running fabric

`demo-add-network.xml` adds tenant `t2` with network `backup` for server1 (VLAN 20) and
server3 (VLAN 30). The tags differ: each leaf maps its own to the network.

```sh
docker exec dorsi-fabric-3stage-server1 sh -c 'ip link add link bond0 name bond0.20 type vlan id 20; ip link set bond0.20 up; ip address add 10.20.0.11/24 dev bond0.20'
docker exec dorsi-fabric-3stage-server3 sh -c 'ip link add link eth1 name eth1.30 type vlan id 30; ip link set eth1.30 up; ip address add 10.20.0.13/24 dev eth1.30'
curl -u admin:admin -sS -w '%{http_code}\n' -X PATCH -H "Content-Type: application/yang-data+xml" -d @demo-add-network.xml $API/restconf/data
sleep 15
docker exec dorsi-fabric-3stage-server1 ping -c 5 10.20.0.13
```

The answer is 204, and the ping works. The tenants stay apart: `t2` has no VRF, so
nothing routes between `backup` and the networks of `t1`.

## 5. A mistake is refused as a whole

`demo-invalid.xml` puts the same network on VLAN 10 of server1, which `web` uses.

```sh
curl -u admin:admin -sS -w '\n%{http_code}\n' -X PATCH -H "Content-Type: application/yang-data+xml" -d @demo-invalid.xml $API/restconf/data
docker exec dorsi-fabric-3stage-server1 ping -c 5 10.20.0.13
```

dorsi refuses it and answers with the reason (status 500 for now, StratoWeave has no
better one for it). No switch changes: the ping still works.

## 6. Lose a link of a dual-homed server

```sh
docker exec -d dorsi-fabric-3stage-server3 sh -c 'ping -i 0.2 -c 100 10.10.10.11 > /tmp/demo.log'
sleep 4
docker exec dorsi-fabric-3stage-leaf1 sr_cli -ec "interface ethernet-1/1 admin-state disable"
sleep 20
docker exec dorsi-fabric-3stage-server3 tail -2 /tmp/demo.log
docker exec dorsi-fabric-3stage-leaf1 sr_cli -ec "interface ethernet-1/1 admin-state enable"
```

server1 stays reachable over leaf2. SR Linux can lose a few replies at the change.

## 7. Remove the service

```sh
curl -u admin:admin -sS -w '%{http_code}\n' -X DELETE $API/restconf/data/ip-fabric:ip-fabric/fabric=dc1/server=server1/attachment=t2,backup
curl -u admin:admin -sS -w '%{http_code}\n' -X DELETE $API/restconf/data/ip-fabric:ip-fabric/fabric=dc1/server=server3/attachment=t2,backup
curl -u admin:admin -sS -w '%{http_code}\n' -X DELETE $API/restconf/data/ip-fabric:ip-fabric/fabric=dc1/tenant=t2
sleep 15
docker exec dorsi-fabric-3stage-leaf1 sr_cli "show network-instance summary" | grep -c t2
```

Nothing of `t2` is left (0), and `make check-overlay` still passes.

## 8. Stop the lab

```sh
make stop INTERACTIVE=
```
