.PHONY: $(addprefix platform-wait-,$(ROUTERS_XR) $(ROUTERS_CRPD) $(ROUTERS_VJUNOS) $(ROUTERS_N9KV) $(ROUTERS_CEOS) $(ROUTERS_SRL))

$(addprefix platform-wait-,$(ROUTERS_XR)):
# Wait for "smartlicserver[212]: %LICENSE-SMART_LIC-3-COMM_FAILED : Communications failure with the Cisco Smart License Utility (CSLU) : Unable to resolve server hostname/domain name" to appear in the container logs
	timeout --foreground $(WAIT) bash -c "until docker logs $(TESTENV)-$(@:platform-wait-%=%) 2>&1 | grep -q 'smartlicserver'; do sleep 1; done"
	docker run $(INTERACTIVE) --rm --network container:$(TESTENV)-sweave ghcr.io/stratoweave/ncurl --host $(@:platform-wait-%=%) --port 830 --username clab --password clab@123 hello

$(addprefix platform-wait-,$(ROUTERS_CRPD)):
# Wait for "Server listening on unix:/var/run/japi_na-grpcd" to appear in the container logs
	timeout --foreground $(WAIT) bash -c "until docker logs $(TESTENV)-$(@:platform-wait-%=%) 2>&1 | grep -q 'Server listening on unix:/var/run/japi_na-grpcd'; do sleep 1; done"
	docker run $(INTERACTIVE) --rm --network container:$(TESTENV)-sweave ghcr.io/stratoweave/ncurl --host $(@:platform-wait-%=%) --port 830 --username clab --password clab@123 hello

# vJunos-switch is a VM in its container: docker reports it healthy once Junos
# has booted
$(addprefix platform-wait-,$(ROUTERS_VJUNOS)): WAIT=600s
$(addprefix platform-wait-,$(ROUTERS_VJUNOS)):
	timeout --foreground $(WAIT) bash -c 'until [ "$$(docker inspect -f {{.State.Health.Status}} $(TESTENV)-$(@:platform-wait-%=%))" = healthy ]; do sleep 5; done'
	docker run $(INTERACTIVE) --rm --network container:$(TESTENV)-sweave ghcr.io/stratoweave/ncurl --host $(@:platform-wait-%=%) --port 830 --username clab --password clab@123 hello

# Nexus 9300v is a VM in its container too: the vrnetlab launcher writes
# "Startup complete in: <time>" once NX-OS has booted and taken the startup
# configuration (about 7 minutes on an idle x86 KVM host)
$(addprefix platform-wait-,$(ROUTERS_N9KV)): WAIT=1200s
$(addprefix platform-wait-,$(ROUTERS_N9KV)):
	timeout --foreground $(WAIT) bash -c "until docker logs $(TESTENV)-$(@:platform-wait-%=%) 2>&1 | grep -q 'Startup complete'; do sleep 5; done"
	docker run $(INTERACTIVE) --rm --network container:$(TESTENV)-sweave ghcr.io/stratoweave/ncurl --host $(@:platform-wait-%=%) --port 830 --username clab --password clab@123 hello

# cEOS writes "Completing EOS initialization: [  OK  ]" once EOS has booted
# (about 35 s), which can be after `containerlab deploy` has returned. The
# NETCONF server takes the login a few seconds later, so retry the hello.
$(addprefix platform-wait-,$(ROUTERS_CEOS)): WAIT=300s
$(addprefix platform-wait-,$(ROUTERS_CEOS)):
	timeout --foreground $(WAIT) bash -c "until docker logs $(TESTENV)-$(@:platform-wait-%=%) 2>&1 | grep -q 'Completing EOS initialization'; do sleep 2; done"
	timeout --foreground 60s bash -c "until docker run --rm --network container:$(TESTENV)-sweave ghcr.io/stratoweave/ncurl --host $(@:platform-wait-%=%) --port 830 --username clab --password clab@123 hello; do sleep 5; done"

# SR Linux writes no line to the container logs once it is ready, but
# `containerlab deploy` itself waits for it and commits the startup
# configuration before it returns: only check that NETCONF takes the login
$(addprefix platform-wait-,$(ROUTERS_SRL)):
	docker run $(INTERACTIVE) --rm --network container:$(TESTENV)-sweave ghcr.io/stratoweave/ncurl --host $(@:platform-wait-%=%) --port 830 --username clab --password clab@123 hello

$(addprefix platform-cli-,$(ROUTERS_VJUNOS)):
	docker exec -it $(TESTENV)-sweave sshpass -p clab@123 ssh -o StrictHostKeyChecking=no clab@$(subst platform-cli-,,$@)

# $(call vjunos_cli,<switch>,<command>): run a Junos CLI command on a vJunos-switch
vjunos_cli = docker exec $(TESTENV)-sweave sshpass -p clab@123 ssh -o StrictHostKeyChecking=no -o LogLevel=ERROR clab@$(1) "$(2)"

.PHONY: cli $(addprefix platform-cli-,$(ROUTERS_XR) $(ROUTERS_CRPD) $(ROUTERS_VJUNOS))

$(addprefix platform-cli-,$(ROUTERS_XR)):
	docker exec -it $(TESTENV)-$(subst platform-cli-,,$@) /pkg/bin/xr_cli.sh

$(addprefix platform-cli-,$(ROUTERS_CRPD)):
	docker exec -it $(TESTENV)-$(subst platform-cli-,,$@) cli

# Core routers in the order of their netinfra id, so the Nth router has the
# loopback 10.0.0.N (see the CFS layer).
CORE_ROUTERS = $(ROUTERS_XR) $(ROUTERS_CRPD)
CORE_LOOPBACK_PREFIX ?= 10.0.0
ping_cmd = ping $(2) source $(CORE_LOOPBACK_PREFIX).$(1) count 1

$(addprefix test-ping-,$(ROUTERS_XR)): WAIT ?= 120s
$(addprefix test-ping-,$(ROUTERS_XR)):
	timeout --foreground $(WAIT) bash -c "until docker exec $(TESTENV)-$(@:test-ping-%=%) /pkg/bin/xr_cli.sh '$(call ping_cmd,$(ID),$(IP))' | grep -q '!'; do sleep 1; done"

$(addprefix test-ping-,$(ROUTERS_CRPD)): WAIT ?= 120s
$(addprefix test-ping-,$(ROUTERS_CRPD)):
	timeout --foreground $(WAIT) bash -c "until docker exec $(TESTENV)-$(@:test-ping-%=%) cli -c '$(call ping_cmd,$(ID),$(IP)) rapid' | grep -q '1 packets received'; do sleep 1; done"

.PHONY: test-ping
test-ping::
# Do a full mesh of pings between all core router loopbacks
	@set -e; n=$(words $(CORE_ROUTERS)); \
	for i in $$(seq 1 $$n); do \
		for j in $$(seq 1 $$n); do \
			if [ $$i -ne $$j ]; then \
				$(MAKE) test-ping-$$(echo "$(CORE_ROUTERS)" | cut -d' ' -f$$i) ID=$$i IP=$(CORE_LOOPBACK_PREFIX).$$j; \
			fi; \
		done; \
	done
