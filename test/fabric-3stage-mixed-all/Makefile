TESTENV=dorsi-fabric-3stage-mixed-all

ROUTERS_SRL=leaf1
ROUTERS_N9KV=leaf2 spine1
ROUTERS_VJUNOS=leaf3 spine2
ROUTERS_CEOS=leaf4 spine3

include ../common/clab.mk
include ../common/containers.mk
include ../common/quicklab.mk
include ../common/overlay.mk

# ip-fabric-routed.xml (CONFIG=ip-fabric-routed.xml): every pair of vendors of
# leaves, bridged in web and in db, and routed between them both ways, with full
# 1500 byte frames to the next leaf too. server<n> is in web and dbserver<n> in
# db, on leaf<n>: 16 checks from each leaf, 64 in all. Every check runs; the
# failed ones are listed at the end.
LEAVES = 1 2 3 4
.PHONY: check-all
check-all:
	@failed=""; for n in $(LEAVES); do \
		for m in $(LEAVES); do \
			if [ $$n != $$m ]; then \
				( $(call overlay_ping,server$$n,10.10.10.1$$m) ) || failed="$$failed server$$n->10.10.10.1$$m"; \
				( $(call overlay_ping,dbserver$$n,10.20.20.1$$m) ) || failed="$$failed dbserver$$n->10.20.20.1$$m"; \
			fi; \
			( $(call overlay_ping,server$$n,10.20.20.1$$m) ) || failed="$$failed server$$n->10.20.20.1$$m"; \
			( $(call overlay_ping,dbserver$$n,10.10.10.1$$m) ) || failed="$$failed dbserver$$n->10.10.10.1$$m"; \
		done; \
		m=$$(( n % $(words $(LEAVES)) + 1 )); \
		( $(call overlay_ping_mtu,server$$n,10.20.20.1$$m) ) || failed="$$failed server$$n->10.20.20.1$$m(1500)"; \
		( $(call overlay_ping_mtu,server$$n,10.10.10.1$$m) ) || failed="$$failed server$$n->10.10.10.1$$m(1500)"; \
	done; \
	if [ -n "$$failed" ]; then echo "FAILED:$$failed"; exit 1; fi; echo "check-all: all passed"
