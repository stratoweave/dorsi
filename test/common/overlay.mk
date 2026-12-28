# Checks of the EVPN-VXLAN overlay in a lab. A check fails on any lost or
# duplicated reply: ping itself only fails when no reply comes at all.

# $(call overlay_ping,<server>,<address>): ping <address> from <server>
overlay_ping = out=$$(docker exec $(TESTENV)-$(1) ping -c 5 -i 0.3 -W 2 $(2)); echo "$$out"; \
	echo "$$out" | grep -q " 0% packet loss" || { echo "FAIL: $(1) -> $(2) lost replies"; exit 1; }; \
	! echo "$$out" | grep -q DUP || { echo "FAIL: $(1) -> $(2) duplicated replies"; exit 1; }

# $(call overlay_ping_mtu,<server>,<address>): the same with full 1500 byte
# frames that may not be fragmented: VXLAN adds 50 bytes on the fabric links,
# which need an IP MTU above 1550 for them
overlay_ping_mtu = out=$$(docker exec $(TESTENV)-$(1) ping -M do -s 1472 -c 3 -W 2 $(2)); echo "$$out"; \
	echo "$$out" | grep -q " 0% packet loss" || { echo "FAIL: $(1) -> $(2) lost 1500 byte frames"; exit 1; }

# $(call overlay_failover,<server>,<address>,<leaf>,<port>): ping <address>
# from <server> every 0.2 s while <port> of <leaf>, a port of an ESI-LAG, goes
# down and then up again. Each change must lose and duplicate no reply. The
# port is enabled again whatever the outcome.
overlay_failover = rc=0; for state in disable enable; do \
	docker exec -d $(TESTENV)-$(1) sh -c 'ping -i 0.2 -c 100 $(2) > /tmp/failover.log 2>&1'; \
	sleep 4; \
	docker exec $(TESTENV)-$(3) sr_cli -ec "interface $(4) admin-state $$state" > /dev/null; \
	sleep 18; \
	out=$$(docker exec $(TESTENV)-$(1) cat /tmp/failover.log); \
	echo "$(3) $(4) $$state: $$(echo "$$out" | grep 'packet loss')"; \
	echo "$$out" | grep -q " 0% packet loss" || { echo "FAIL: $(1) -> $(2) lost replies when $(3) $(4) went $$state"; rc=1; }; \
	! echo "$$out" | grep -q DUP || { echo "FAIL: $(1) -> $(2) duplicated replies when $(3) $(4) went $$state"; rc=1; }; \
	done; \
	docker exec $(TESTENV)-$(3) sr_cli -ec "interface $(4) admin-state enable" > /dev/null; \
	exit $$rc

# $(call overlay_wait_ping,<server>,<address>,<seconds>): wait until <server>
# reaches <address> for 10 s without a loss, at most <seconds>. Right after a
# network appears the overlay still converges for a few seconds: the first
# replies can come back and a dual-homed server then loses some while the
# EVPN routes of its ESI-LAG arrive (CI, 2026-12-27 and 2026-12-28). So one
# good round of pings is not enough; twenty in a row, 0.5 s apart, are.
overlay_wait_ping = end=$$(( $$(date +%s) + $(3) )); \
	until docker exec $(TESTENV)-$(1) ping -c 20 -i 0.5 -W 1 $(2) 2>&1 | grep -q " 0% packet loss"; do \
		[ $$(date +%s) -lt $$end ] || { echo "FAIL: $(1) did not reach $(2) for 10 s without a loss within $(3) s"; exit 1; }; \
		sleep 1; \
	done; \
	echo "$(1) reaches $(2)"

# The number of commits of each SR Linux switch, a line per switch
srl_commits = for sw in $(ROUTERS_SRL); do \
	echo "$$sw $$(docker exec $(TESTENV)-$$sw sr_cli 'info from state system configuration commit *' | grep -c 'commit [0-9]* {')"; \
	done

# $(call dorsi_restart,<server>,<address>): stop dorsi and start it again
# while <server> pings <address> every 0.2 s for 120 s. Once dorsi has read
# the configuration of every switch again, and 30 s later, no reply may be lost
# or duplicated and no switch may have a new commit: a restarted dorsi finds
# its configuration in place and changes nothing.
dorsi_restart = mkdir -p logs; rc=0; \
	$(srl_commits) > logs/commits-before-restart.txt; \
	docker exec -d $(TESTENV)-$(1) sh -c 'ping -i 0.2 -c 600 $(2) > /tmp/restart.log 2>&1'; \
	sleep 4; \
	docker exec $(TESTENV)-sweave pkill -x dorsi; \
	sleep 2; \
	! docker exec $(TESTENV)-sweave pidof dorsi > /dev/null || { echo "FAIL: dorsi did not stop"; exit 1; }; \
	echo "dorsi stopped, starting it again"; \
	$(MAKE) --no-print-directory run-background; \
	$(MAKE) --no-print-directory wait-dorsi-ready || exit 1; \
	sleep 30; \
	$(srl_commits) > logs/commits-after-restart.txt; \
	while docker exec $(TESTENV)-$(1) pidof ping > /dev/null; do sleep 2; done; \
	out=$$(docker exec $(TESTENV)-$(1) cat /tmp/restart.log); \
	echo "$(1) -> $(2) during the restart: $$(echo "$$out" | grep 'packet loss')"; \
	echo "$$out" | grep -q " 0% packet loss" || { echo "FAIL: $(1) -> $(2) lost replies during the restart"; rc=1; }; \
	! echo "$$out" | grep -q DUP || { echo "FAIL: $(1) -> $(2) duplicated replies during the restart"; rc=1; }; \
	if diff logs/commits-before-restart.txt logs/commits-after-restart.txt > /dev/null; then \
		echo "No switch has a new commit"; \
	else \
		echo "FAIL: the restart changed switches (commits before | after):"; \
		paste logs/commits-before-restart.txt logs/commits-after-restart.txt; rc=1; \
	fi; \
	docker exec $(TESTENV)-sweave pidof dorsi > /dev/null || { echo "FAIL: dorsi is not running"; rc=1; }; \
	exit $$rc

# Run check-overlay until it passes, at most OVERLAY_TIMEOUT seconds: after
# dorsi starts, the switches need a while for their configuration, BGP and
# EVPN. The output of the last try is shown.
OVERLAY_TIMEOUT ?= 300
.PHONY: wait-overlay
wait-overlay:
	@mkdir -p logs; end=$$(( $$(date +%s) + $(OVERLAY_TIMEOUT) )); try=1; \
	until $(MAKE) --no-print-directory check-overlay > logs/wait-overlay.log 2>&1; do \
		if [ $$(date +%s) -ge $$end ]; then \
			cat logs/wait-overlay.log; \
			echo "FAIL: check-overlay did not pass within $(OVERLAY_TIMEOUT) s ($$try tries)"; \
			exit 1; \
		fi; \
		try=$$((try + 1)); sleep 10; \
	done; \
	cat logs/wait-overlay.log; \
	echo "check-overlay passed on try $$try"
