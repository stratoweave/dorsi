TESTENV=dorsi-fabric-3stage-mixed-vjunos

ROUTERS_SRL=leaf1 spine2
ROUTERS_VJUNOS=leaf2 leaf3 spine1

include ../common/clab.mk
include ../common/containers.mk
include ../common/quicklab.mk
include ../common/overlay.mk

# The underlay: every vJunos-switch reaches the loopback of every switch from
# its own loopback (10.0.0.<id>, id as in ip-fabric.xml). The spines share an
# AS, so a spine does not reach the other spine's loopback.
LOOPBACKS=10.0.0.1 10.0.0.2 10.0.0.3 10.0.0.11 10.0.0.12
VJUNOS_IDS=leaf2:2 leaf3:3 spine1:11

.PHONY: check-underlay
check-underlay:
	@set -e; for sw in $(VJUNOS_IDS); do name=$${sw%%:*}; id=$${sw##*:}; \
		for lo in $(LOOPBACKS); do \
			case $$name:$$lo in spine*:10.0.0.1?) continue;; esac; \
			out=$$($(call vjunos_cli,$$name,ping $$lo source 10.0.0.$$id count 3 rapid)); \
			echo "$$out" | grep -q "3 packets received" || { echo "FAIL: $$name -> $$lo"; echo "$$out"; exit 1; }; \
			echo "ok: $$name -> $$lo"; \
		done; \
	done

# The overlay of ip-fabric-overlay.xml (CONFIG=ip-fabric-overlay.xml), layer 2:
# network t1/web joins server1 (leaf1, SR Linux), server2 and server3 (leaf2 and
# leaf3, vJunos-switch), server3 with VLAN 31 instead of 30; t1/db server2 and
# server3.
.PHONY: check-overlay
check-overlay:
	@$(call overlay_ping,server1,10.10.10.12)
	@$(call overlay_ping,server1,10.10.10.13)
	@$(call overlay_ping,server2,10.10.10.11)
	@$(call overlay_ping,server2,10.10.10.13)
	@$(call overlay_ping,server3,10.10.10.11)
	@$(call overlay_ping,server2,10.20.20.13)
	@$(call overlay_ping_mtu,server1,10.10.10.12)
	@$(call overlay_ping_mtu,server2,10.10.10.13)
	@$(call overlay_ping_mtu,server3,10.10.10.11)

# ip-fabric-routed.xml (CONFIG=ip-fabric-routed.xml) routes both networks in VRF
# t1/main. server2 is in db only there: setup-routed takes its address in web
# away, makes server3 untagged in db, and gives server1 and server2 routes through the gateways.
.PHONY: setup-routed
setup-routed:
	docker exec $(TESTENV)-server2 sh -c 'ip address flush dev eth1.30; ip route replace 10.10.10.0/24 via 10.20.20.1'
	docker exec $(TESTENV)-server1 ip route replace 10.20.20.0/24 via 10.10.10.1
	docker exec $(TESTENV)-server3 sh -c 'ip address flush dev eth1.40; ip address replace 10.20.20.13/24 dev eth1'

.PHONY: check-routed
check-routed:
	@$(call overlay_ping,server1,10.10.10.13)
	@$(call overlay_ping,server2,10.20.20.13)
	@$(call overlay_ping,server1,10.20.20.12)
	@$(call overlay_ping,server2,10.10.10.11)
	@$(call overlay_ping,server1,10.10.10.1)
	@$(call overlay_ping,server2,10.20.20.1)
	@$(call overlay_ping,server2,10.10.10.1)
	@$(call overlay_ping,server3,10.20.20.1)
	@$(call overlay_ping,server3,10.10.10.1)
	@$(call overlay_ping_mtu,server1,10.20.20.12)

# ip-fabric-lag.xml (CONFIG=ip-fabric-lag.xml) adds server4 to web, on an ESI-LAG
# of leaf2 and leaf3
.PHONY: check-lag
check-lag: check-overlay
	@$(call overlay_ping,server4,10.10.10.11)
	@$(call overlay_ping,server4,10.10.10.12)
	@$(call overlay_ping,server4,10.10.10.13)
	@$(call overlay_ping,server1,10.10.10.14)
	@$(call overlay_ping,server2,10.10.10.14)
	@$(call overlay_ping,server3,10.10.10.14)
	@$(call overlay_ping_mtu,server4,10.10.10.11)

# ip-fabric-lag-routed.xml (CONFIG=ip-fabric-lag-routed.xml): server4 on its LAG in
# web, routed to db. setup-lag-routed gives it the route.
.PHONY: setup-lag-routed
setup-lag-routed: setup-routed
	docker exec $(TESTENV)-server4 ip route replace 10.20.20.0/24 via 10.10.10.1

.PHONY: check-lag-routed
check-lag-routed: check-routed
	@$(call overlay_ping,server4,10.10.10.1)
	@$(call overlay_ping,server4,10.20.20.1)
	@$(call overlay_ping,server4,10.10.10.13)
	@$(call overlay_ping,server4,10.20.20.12)
	@$(call overlay_ping,server2,10.10.10.14)
	@$(call overlay_ping,server1,10.10.10.14)
	@$(call overlay_ping_mtu,server4,10.20.20.12)
