TESTENV=dorsi-fabric-3stage

ROUTERS_SRL=leaf1 leaf2 leaf3 spine1 spine2

include ../common/clab.mk
include ../common/containers.mk
include ../common/quicklab.mk
include ../common/overlay.mk

# The overlay of ip-fabric.xml: server1 (on an ESI-LAG of leaf1 and leaf2) and
# server3 (on leaf3) share network t1/web, so a ping between them crosses the
# fabric over VXLAN. server2 is in network t1/db, which VRF main routes to
# t1/web. Then the EVPN state the leaves hold for it.
.PHONY: check-overlay
check-overlay:
	@$(call overlay_ping,server1,10.10.10.13)
	@$(call overlay_ping,server3,10.10.10.11)
	@$(call overlay_ping,server1,10.10.20.12)
	@$(call overlay_ping,server3,10.10.20.12)
	@$(call overlay_ping_mtu,server1,10.10.10.13)
	@$(call overlay_ping_mtu,server1,10.10.20.12)
	docker exec $(TESTENV)-leaf3 sr_cli "show network-instance t1-main route-table"
	docker exec $(TESTENV)-leaf3 sr_cli "show network-instance default protocols bgp routes evpn route-type summary"
	docker exec $(TESTENV)-leaf3 sr_cli "show network-instance t1-web bridge-table mac-table all"
	docker exec $(TESTENV)-leaf1 sr_cli "show system network-instance ethernet-segments"

# A port of each ESI-LAG goes down and up again while traffic crosses it,
# bridged (server3 to server1) and routed (server1 to server2)
.PHONY: check-overlay-failover
check-overlay-failover:
	@$(call overlay_failover,server3,10.10.10.11,leaf1,ethernet-1/1)
	@$(call overlay_failover,server1,10.10.20.12,leaf2,ethernet-1/2)

# The API changes the running fabric, as in steps 4 and 5 of docs/demo.md.
# demo-add-network.xml adds network t2/backup for server1 (VLAN 20) and
# server3 (VLAN 30), which then reach each other across the overlay.
# demo-invalid.xml puts that network on VLAN 10 of server1, which t1/web uses:
# dorsi refuses it as a whole and t2/backup keeps working.
check-api::
	docker exec $(TESTENV)-server1 sh -c 'ip link add link bond0 name bond0.20 type vlan id 20 2> /dev/null; ip link set bond0.20 up; ip address replace 10.20.0.11/24 dev bond0.20'
	docker exec $(TESTENV)-server3 sh -c 'ip link add link eth1 name eth1.30 type vlan id 30 2> /dev/null; ip link set eth1.30 up; ip address replace 10.20.0.13/24 dev eth1.30'
	@code=$$(curl -u admin:admin -sS -o logs/api-add-network.txt -w '%{http_code}' -X PATCH \
		-H "Content-Type: application/yang-data+xml" -d @demo-add-network.xml $(STRATOWEAVE_API_ORIGIN)/restconf/data); \
	cat logs/api-add-network.txt; \
	[ "$$code" = 204 ] || { echo "FAIL: adding network t2/backup answered $$code, not 204"; exit 1; }; \
	echo "demo-add-network.xml accepted (204)"
	@$(call overlay_wait_ping,server1,10.20.0.13,120)
	@$(call overlay_ping,server1,10.20.0.13)
	@code=$$(curl -u admin:admin -sS -o logs/api-invalid.txt -w '%{http_code}' -X PATCH \
		-H "Content-Type: application/yang-data+xml" -d @demo-invalid.xml $(STRATOWEAVE_API_ORIGIN)/restconf/data); \
	cat logs/api-invalid.txt; echo; \
	case "$$code" in 2*) echo "FAIL: demo-invalid.xml was accepted ($$code)"; exit 1;; esac; \
	echo "demo-invalid.xml refused ($$code)"
	@$(call overlay_ping,server1,10.20.0.13)

# dorsi restarts while server3 reaches server1 bridged across the fabric. If
# check-api has added network t2/backup, the restarted dorsi keeps it (its
# database) and the network still works.
.PHONY: check-restart
check-restart:
	@$(call dorsi_restart,server3,10.10.10.11)
	@if docker exec $(TESTENV)-server1 ip -4 address show bond0.20 2> /dev/null | grep -q 10.20.0.11; then \
		echo "t2/backup, added through the API, after the restart:"; \
		$(call overlay_ping,server1,10.20.0.13); \
	fi
