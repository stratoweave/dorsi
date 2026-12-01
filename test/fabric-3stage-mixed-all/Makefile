TESTENV=dorsi-fabric-3stage-mixed-all

ROUTERS_SRL=leaf1
ROUTERS_N9KV=leaf2 spine1
ROUTERS_VJUNOS=leaf3 spine2

include ../common/clab.mk
include ../common/containers.mk
include ../common/quicklab.mk
include ../common/overlay.mk

# ip-fabric-routed.xml (CONFIG=ip-fabric-routed.xml): every pair of vendors of
# leaves, bridged in web and in db, and routed between them both ways, with full
# 1500 byte frames too. server<n> is in web and dbserver<n> in db, on leaf<n>.
.PHONY: check-all
check-all:
	@$(call overlay_ping,server1,10.20.20.11)
	@$(call overlay_ping,dbserver1,10.10.10.11)
	@$(call overlay_ping,server1,10.10.10.12)
	@$(call overlay_ping,dbserver1,10.20.20.12)
	@$(call overlay_ping,server1,10.20.20.12)
	@$(call overlay_ping,dbserver1,10.10.10.12)
	@$(call overlay_ping,server1,10.10.10.13)
	@$(call overlay_ping,dbserver1,10.20.20.13)
	@$(call overlay_ping,server1,10.20.20.13)
	@$(call overlay_ping,dbserver1,10.10.10.13)
	@$(call overlay_ping_mtu,server1,10.20.20.12)
	@$(call overlay_ping_mtu,server1,10.10.10.12)
	@$(call overlay_ping,server2,10.10.10.11)
	@$(call overlay_ping,dbserver2,10.20.20.11)
	@$(call overlay_ping,server2,10.20.20.11)
	@$(call overlay_ping,dbserver2,10.10.10.11)
	@$(call overlay_ping,server2,10.20.20.12)
	@$(call overlay_ping,dbserver2,10.10.10.12)
	@$(call overlay_ping,server2,10.10.10.13)
	@$(call overlay_ping,dbserver2,10.20.20.13)
	@$(call overlay_ping,server2,10.20.20.13)
	@$(call overlay_ping,dbserver2,10.10.10.13)
	@$(call overlay_ping_mtu,server2,10.20.20.13)
	@$(call overlay_ping_mtu,server2,10.10.10.13)
	@$(call overlay_ping,server3,10.10.10.11)
	@$(call overlay_ping,dbserver3,10.20.20.11)
	@$(call overlay_ping,server3,10.20.20.11)
	@$(call overlay_ping,dbserver3,10.10.10.11)
	@$(call overlay_ping,server3,10.10.10.12)
	@$(call overlay_ping,dbserver3,10.20.20.12)
	@$(call overlay_ping,server3,10.20.20.12)
	@$(call overlay_ping,dbserver3,10.10.10.12)
	@$(call overlay_ping,server3,10.20.20.13)
	@$(call overlay_ping,dbserver3,10.10.10.13)
	@$(call overlay_ping_mtu,server3,10.20.20.11)
	@$(call overlay_ping_mtu,server3,10.10.10.11)
