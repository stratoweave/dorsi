.PHONY: $(addprefix platform-wait-,$(ROUTERS_VJUNOS) $(ROUTERS_N9KV) $(ROUTERS_CEOS) $(ROUTERS_SRL))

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

.PHONY: cli $(addprefix platform-cli-,$(ROUTERS_VJUNOS))

