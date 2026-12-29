build-sweave-image:
	docker build --build-arg http_proxy=$(http_proxy) --build-arg https_proxy=$(https_proxy) -t dorsi-sweave-base -f ../common/Dockerfile.sweave .

# The sweave container publishes the dorsi HTTP port 80 (APIs + embedded
# Web UI) on 127.0.0.1:$(WEBUI_PORT) (see the `ports:` in each
# *.clab.yml). Discover the actual host port at parse time so port overrides
# keep working.
STRATOWEAVE_API_ORIGIN := $(shell port=$$(docker port $(TESTENV)-sweave 80/tcp 2>/dev/null | sed -n 's/.*:\([0-9][0-9]*\)$$/\1/p' | head -n 1); if [ -n "$$port" ]; then echo "http://localhost:$$port"; fi)

licenses/%:
# Ensure the symlink to the licenses private repo exists in the project root
	@if [ ! -d ../../licenses ]; then \
		echo "Error: licenses directory not found."; \
		if [ ! -d ../../../licenses ]; then \
			REMOTE_URL=$$(git remote get-url origin); \
			LICENSES_URL="$$(echo "$$REMOTE_URL" | sed -E 's|/[^/]+$$|/licenses.git|')"; \
			echo "Cloning licenses repository from $$LICENSES_URL"; \
			(cd ../../.. && git clone "$$LICENSES_URL") || \
			(echo "Failed to clone licenses repository." && exit 1); \
		else \
			echo "Found existing licenses repository at ../../../licenses"; \
		fi; \
		echo "Creating symlink to licenses directory..."; \
		ln -s ../licenses ../../licenses || \
		(echo "Failed to create symlink to licenses directory." && exit 1); \
	fi
# Copy the requested license file to the test directory. We run containerlab in
# a container, meaning we cannot follow a symlink outside of the current
# project directory.
	mkdir -p licenses
	cp ../../licenses/$* $@

.PHONY: start
start: build-sweave-image
	$(CLAB_BIN) deploy --topo $(TESTENV:dorsi-%=%).clab.yml --log-level debug --reconfigure
	@$(MAKE) --no-print-directory api-url
	@echo "DORSI Web UI: http://localhost:$(WEBUI_PORT)"

WEBUI_HOST ?= 127.0.0.1
# Vite dev server port. The embedded UI already occupies WEBUI_PORT.
WEBUI_DEV_PORT ?= 5173
WEBUI_PIDFILE ?= logs/webui-dev.pid
WEBUI_LOG ?= logs/webui-dev.log
WEBUI_PATH := $(abspath ../../webui)

.PHONY: api-url
api-url:
	@echo "$(STRATOWEAVE_API_ORIGIN)"

.PHONY: dev-webui
dev-webui:
	@mkdir -p logs
	@listener_pid=$$(lsof -iTCP:$(WEBUI_DEV_PORT) -sTCP:LISTEN -n -P -t 2>/dev/null | head -n 1); \
	if [ -n "$$listener_pid" ]; then \
		cmd=$$(ps -p "$$listener_pid" -o args= 2>/dev/null); \
		if printf '%s' "$$cmd" | grep -Fq 'webui/node_modules/.bin/vite dev'; then \
			echo "$$listener_pid" > "$(WEBUI_PIDFILE)"; \
			echo "WebUI dev server already running on http://$(WEBUI_HOST):$(WEBUI_DEV_PORT) (pid $$listener_pid)"; \
			echo "Log: $(WEBUI_LOG)"; \
			exit 0; \
		fi; \
		echo "Port $(WEBUI_DEV_PORT) is already in use by: $$cmd"; \
		exit 1; \
	fi
	@other_webui_pids=$$(pgrep -f "$(WEBUI_PATH)/[n]ode_modules/.bin/vite dev" 2>/dev/null); \
	if [ -n "$$other_webui_pids" ]; then \
		echo "Found existing WebUI dev process(es): $$other_webui_pids"; \
		echo "Run 'make stop-dev-webui' first"; \
		exit 1; \
	fi
	@if [ -f "$(WEBUI_PIDFILE)" ]; then \
		pid=$$(cat "$(WEBUI_PIDFILE)"); \
		if kill -0 "$$pid" 2>/dev/null; then \
			echo "Tracked WebUI process $$pid is still running but not listening on port $(WEBUI_DEV_PORT)"; \
			echo "Run 'make stop-dev-webui' first"; \
			exit 1; \
		fi; \
		rm -f "$(WEBUI_PIDFILE)"; \
	fi
	@echo "Starting WebUI dev server on http://$(WEBUI_HOST):$(WEBUI_DEV_PORT)"
	@echo "Proxying API requests to $(STRATOWEAVE_API_ORIGIN)"
	@cd $(WEBUI_PATH) && nohup env STRATOWEAVE_API_ORIGIN="$(STRATOWEAVE_API_ORIGIN)" bun run dev -- --host $(WEBUI_HOST) --port $(WEBUI_DEV_PORT) --strictPort </dev/null >"$(abspath $(WEBUI_LOG))" 2>&1 &
	@sleep 3
	@listener_pid=$$(lsof -iTCP:$(WEBUI_DEV_PORT) -sTCP:LISTEN -n -P -t 2>/dev/null | head -n 1); \
	if [ -n "$$listener_pid" ]; then \
		echo "$$listener_pid" > "$(WEBUI_PIDFILE)"; \
		echo "WebUI dev server started (pid $$listener_pid)"; \
		echo "Log: $(WEBUI_LOG)"; \
	else \
		echo "Failed to start WebUI dev server"; \
		rm -f "$(WEBUI_PIDFILE)"; \
		tail -n 40 "$(WEBUI_LOG)" 2>/dev/null || true; \
		exit 1; \
	fi

.PHONY: stop-dev-webui
stop-dev-webui:
	@stopped=0; \
	for pid in $$(pgrep -f "$(WEBUI_PATH)/[n]ode_modules/.bin/vite dev" 2>/dev/null); do \
		if [ "$$pid" != "$$$$" ]; then \
			kill "$$pid" 2>/dev/null || true; \
			stopped=1; \
		fi; \
	done; \
	listener_pid=$$(lsof -iTCP:$(WEBUI_DEV_PORT) -sTCP:LISTEN -n -P -t 2>/dev/null | head -n 1); \
	if [ -n "$$listener_pid" ]; then \
		cmd=$$(ps -p "$$listener_pid" -o args= 2>/dev/null); \
		if printf '%s' "$$cmd" | grep -Fq 'webui/node_modules/.bin/vite dev'; then \
			kill "$$listener_pid" 2>/dev/null || true; \
			stopped=1; \
		else \
			echo "Port $(WEBUI_DEV_PORT) is in use by a non-WebUI process: $$cmd"; \
		fi; \
	fi; \
	if [ -f "$(WEBUI_PIDFILE)" ]; then \
		pid=$$(cat "$(WEBUI_PIDFILE)"); \
		if [ -n "$$pid" ] && [ "$$pid" != "$$$$" ] && kill -0 "$$pid" 2>/dev/null; then \
			kill "$$pid" 2>/dev/null || true; \
			stopped=1; \
		fi; \
		rm -f "$(WEBUI_PIDFILE)"; \
	fi; \
	if [ "$$stopped" -eq 1 ]; then \
		echo "WebUI dev server stopped"; \
	else \
		echo "WebUI dev server is not running"; \
	fi

.PHONY: stop
stop:
	$(CLAB_BIN) destroy --topo $(TESTENV:dorsi-%=%).clab.yml --log-level debug

.PHONY: wait
WAIT?=60
wait: $(addprefix platform-wait-,$(ROUTERS_VJUNOS) $(ROUTERS_N9KV) $(ROUTERS_CEOS) $(ROUTERS_SRL))

# The configuration file sent to dorsi, one per lab directory, and the name of
# the fabric in it
CONFIG ?= ip-fabric.xml
FABRIC ?= dc1

.PHONY: copy
copy:
	docker cp ../../out/bin/dorsi $(TESTENV)-sweave:/dorsi
	docker cp $(CONFIG) $(TESTENV)-sweave:/$(CONFIG)

.PHONY: run
run:
	docker exec $(INTERACTIVE) $(TESTENV)-sweave /dorsi --auth.bootstrap-user admin --auth.bootstrap-password admin --rts-bt-dbg

ifndef CI
INTERACTIVE=-it
else
EXIT_ON_DONE=--exit-on-done
endif

.PHONY: run-and-configure
run-and-configure:
	docker exec $(INTERACTIVE) $(TESTENV)-sweave /dorsi --auth.bootstrap-user admin --auth.bootstrap-password admin $(EXIT_ON_DONE) $(CONFIG) --rts-bt-dbg

# dorsi in the background with the lab's configuration, for CI. It keeps its
# database in DB (LMDB), so that a restarted dorsi still has the changes made
# through its APIs. Its output goes to /dorsi.log in the sweave container (a
# restart appends), which save-logs copies out.
DB ?= /dorsi-db
.PHONY: run-background
run-background:
	docker exec -d $(TESTENV)-sweave sh -c '/dorsi --db $(DB) --auth.bootstrap-user admin --auth.bootstrap-password admin $(CONFIG) --rts-bt-dbg >> /dorsi.log 2>&1'

# Wait until dorsi has read the configuration of every switch and has nothing
# queued for any of them, at most DORSI_READY_TIMEOUT seconds. NX-OS keeps a
# queue for good: it reports defaults that dorsi does not render
# ("Reconciliation loop detected"), so for it only the configuration counts.
# EOS empties its queue since dorsi aligns what it reads from EOS with what it
# sent (src/dorsi/eos_read.act).
DORSI_READY_TIMEOUT ?= 180
.PHONY: wait-dorsi-ready
wait-dorsi-ready:
	@end=$$(( $$(date +%s) + $(DORSI_READY_TIMEOUT) )); \
	for sw in $(LOG_ROUTERS); do \
		case " $(ROUTERS_N9KV) " in \
			*" $$sw "*) queued='"queue_length":' ;; \
			*) queued='"queue_length":0' ;; \
		esac; \
		until info=$$(curl -fsS -u admin:admin -H "Accept: application/json" $(STRATOWEAVE_API_ORIGIN)/device/$$sw/info 2>/dev/null) \
				&& echo "$$info" | grep '"has_running_config":true' | grep -q "$$queued"; do \
			if [ $$(date +%s) -ge $$end ]; then \
				echo "FAIL: dorsi has not read the configuration of $$sw within $(DORSI_READY_TIMEOUT) s"; \
				echo "$$sw: $$info"; \
				exit 1; \
			fi; \
			sleep 2; \
		done; \
	done; \
	echo "dorsi has read the configuration of $(strip $(LOG_ROUTERS))"

# dorsi's northbound APIs answer with the lab's fabric: NETCONF get-config
# (ncurl in the network of the sweave container) and RESTCONF. A lab adds its
# own checks with another check-api:: rule.
.PHONY: check-api
check-api::
	@mkdir -p logs
	docker run --rm --network container:$(TESTENV)-sweave ghcr.io/stratoweave/ncurl \
		--host localhost --port 830 --username admin --password admin get-config > logs/api-netconf.xml
	@grep -q "<name>$(FABRIC)</name>" logs/api-netconf.xml || { echo "FAIL: NETCONF get-config has no fabric $(FABRIC)"; exit 1; }
	curl -u admin:admin -f -sS -H "Accept: application/yang-data+xml" $(STRATOWEAVE_API_ORIGIN)/restconf/data > logs/api-restconf.xml
	@grep -q "<name>$(FABRIC)</name>" logs/api-restconf.xml || { echo "FAIL: RESTCONF has no fabric $(FABRIC)"; exit 1; }
	@echo "NETCONF and RESTCONF answer with fabric $(FABRIC)"

.PHONY: configure
configure:
	$(MAKE) send-config-wait FILE="$(CONFIG)"


.PHONY: tutorial
tutorial:
	$(MAKE) -C ../../ download-release
	$(MAKE) start
	$(MAKE) copy
	$(MAKE) run

.PHONY: dev-tutorial
dev-tutorial:
	$(MAKE) -C ../../ download-release
	$(MAKE) start
	# Sleeping 30 seconds to make sure SR Linux has started properly
	sleep 30
	$(MAKE) copy
	$(MAKE) run-and-configure

.PHONY: shell
shell:
	docker exec -it $(TESTENV)-sweave bash -l


.PHONY: send-config-async
send-config-async:
	curl -u admin:admin -f -X PATCH -H "Content-Type: application/yang-data+xml" -H "Async: true" -d @$(FILE) $(STRATOWEAVE_API_ORIGIN)/restconf/data

.PHONY: send-config-wait
send-config-wait:
	curl -u admin:admin -f -X PATCH -H "Content-Type: application/yang-data+xml" -d @$(FILE) $(STRATOWEAVE_API_ORIGIN)/restconf/data

.PHONY: send-config-json-async
send-config-json-async:
	curl -u admin:admin -f -X PATCH -H "Content-Type: application/yang-data+json" -H "Async: true" -d @$(FILE) $(STRATOWEAVE_API_ORIGIN)/restconf/data

.PHONY: send-config-json-wait
send-config-json-wait:
	curl -u admin:admin -f -X PATCH -H "Content-Type: application/yang-data+json" -d @$(FILE) $(STRATOWEAVE_API_ORIGIN)/restconf/data

.PHONY: send-config-tmf640
send-config-tmf640:
	curl -u admin:admin  -k -sS -X POST -H "Content-Type: application/json" -H "Accept: application/json" -d @$(FILE) $(STRATOWEAVE_API_ORIGIN)/tmf-api/ServiceActivationAndConfiguration/v4/service | jq '.'

.PHONY: send-config-tmf640-stream
send-config-tmf640-stream:
	set -e; \
	json_services=$$(jq -c -f "$(FILTER)" "$(FILE)"); \
	printf '%s\n' "$$json_services" | while IFS= read -r service; do \
		response=$$(curl -u admin:admin -f -k -sS -X POST -H "Content-Type: application/json" -H "Accept: application/json" -d "$$service" $(STRATOWEAVE_API_ORIGIN)/tmf-api/ServiceActivationAndConfiguration/v4/service); \
		printf '%s\n' "$$response" | jq '.'; \
	done

.PHONY: get-config-tmf640
get-config-tmf640:
	curl -u admin:admin -k -sS -H "Accept: application/json" $(STRATOWEAVE_API_ORIGIN)/tmf-api/ServiceActivationAndConfiguration/v4/service$(if $(ID),/$(ID),) | jq '.'

.PHONY: get-tmf633-service-catalog
get-tmf633-service-catalog:
	curl -u admin:admin -k -sS -H "Accept: application/json" $(STRATOWEAVE_API_ORIGIN)/tmf-api/serviceCatalogManagement/v4/serviceCatalog$(if $(ID),/$(ID),) | jq '.'

.PHONY: get-tmf633-service-category
get-tmf633-service-category:
	curl -u admin:admin -k -sS -H "Accept: application/json" $(STRATOWEAVE_API_ORIGIN)/tmf-api/serviceCatalogManagement/v4/serviceCategory$(if $(ID),/$(ID),) | jq '.'

.PHONY: get-tmf633-service-candidate
get-tmf633-service-candidate:
	curl -u admin:admin -k -sS -H "Accept: application/json" $(STRATOWEAVE_API_ORIGIN)/tmf-api/serviceCatalogManagement/v4/serviceCandidate$(if $(ID),/$(ID),) | jq '.'

.PHONY: get-tmf633-service-specification
get-tmf633-service-specification:
	curl -u admin:admin -k -sS -H "Accept: application/json" $(STRATOWEAVE_API_ORIGIN)/tmf-api/serviceCatalogManagement/v4/serviceSpecification$(if $(ID),/$(ID),) | jq '.'

.PHONY: get-config-restconf
get-config-restconf:
	curl -u admin:admin -f -sS -H "Accept: application/yang-data+xml" $(STRATOWEAVE_API_ORIGIN)/restconf/data

.PHONY: get-config-restconf-json
get-config-restconf-json:
	curl -u admin:admin -f -sS -H "Accept: application/yang-data+json" $(STRATOWEAVE_API_ORIGIN)/restconf/data | jq '.'

.PHONY: get-config0 get-config1 get-config2 get-config3
get-config0 get-config1 get-config2 get-config3:
	curl -u admin:admin -H "Accept: application/yang-data+xml" $(STRATOWEAVE_API_ORIGIN)/layer/$(subst get-config,,$@)

.PHONY: get-config-json0 get-config-json1 get-config-json2 get-config-json3
get-config-json0 get-config-json1 get-config-json2 get-config-json3:
	@curl -u admin:admin -H "Accept: application/yang-data+json" $(STRATOWEAVE_API_ORIGIN)/layer/$(subst get-config-json,,$@)

.PHONY: get-config-adata0 get-config-adata1 get-config-adata2 get-config-adata3
get-config-adata0 get-config-adata1 get-config-adata2 get-config-adata3:
	@curl -u admin:admin -H "Accept: application/yang-data+acton-adata" $(STRATOWEAVE_API_ORIGIN)/layer/$(subst get-config-adata,,$@)?loose=$(LAYER_CONFIG_LOOSE)

# Default for /layer/<idx> adata output (query param).
LAYER_CONFIG_LOOSE?=true

.PHONY: get-config-adata-strict0 get-config-adata-strict1 get-config-adata-strict2 get-config-adata-strict3
get-config-adata-strict0 get-config-adata-strict1 get-config-adata-strict2 get-config-adata-strict3:
	@$(MAKE) LAYER_CONFIG_LOOSE=false $(subst -strict,,$@)

# Default format for /device/<name> config endpoints (query param).
DEVICE_CONFIG_FORMAT?=xml

# Every switch of the lab, of any vendor: the device helpers below,
# test-get-config and save-logs
LOG_ROUTERS = $(ROUTERS_VJUNOS) $(ROUTERS_N9KV) $(ROUTERS_CEOS) $(ROUTERS_SRL)

# "target" is the StratoWeave's intended configuration, i.e. the configuration
# *we* want on the device. Note how this is not NMDA-speak for "intended
# configuration" of the device itself.
.PHONY: $(addprefix get-target-,$(LOG_ROUTERS))
$(addprefix get-target-,$(LOG_ROUTERS)):
	@curl -u admin:admin $(STRATOWEAVE_API_ORIGIN)/device/$(subst get-target-,,$@)/target?format=$(DEVICE_CONFIG_FORMAT)

.PHONY: $(addprefix get-target-adata-,$(LOG_ROUTERS))
$(addprefix get-target-adata-,$(LOG_ROUTERS)):
	@$(MAKE) DEVICE_CONFIG_FORMAT=adata $(subst adata-,,$@)

# "running" is the currently running configuration on the device, which in
# NMDA-speak is the "intended configuration".
.PHONY: $(addprefix get-running-,$(LOG_ROUTERS))
$(addprefix get-running-,$(LOG_ROUTERS)):
	@curl -u admin:admin $(STRATOWEAVE_API_ORIGIN)/device/$(subst get-running-,,$@)/running?format=$(DEVICE_CONFIG_FORMAT)

.PHONY: $(addprefix get-running-adata-,$(LOG_ROUTERS))
$(addprefix get-running-adata-,$(LOG_ROUTERS)):
	@$(MAKE) DEVICE_CONFIG_FORMAT=adata $(subst adata-,,$@)

.PHONY: $(addprefix get-diff-,$(LOG_ROUTERS))
$(addprefix get-diff-,$(LOG_ROUTERS)):
	@curl -u admin:admin $(STRATOWEAVE_API_ORIGIN)/device/$(subst get-diff-,,$@)/diff?format=$(DEVICE_CONFIG_FORMAT)

.PHONY: $(addprefix get-diff-adata-,$(LOG_ROUTERS))
$(addprefix get-diff-adata-,$(LOG_ROUTERS)):
	@$(MAKE) DEVICE_CONFIG_FORMAT=adata $(subst adata-,,$@)

.PHONY: $(addprefix resync-,$(LOG_ROUTERS))
$(addprefix resync-,$(LOG_ROUTERS)):
	@curl -u admin:admin $(STRATOWEAVE_API_ORIGIN)/device/$(subst resync-,,$@)/resync

.PHONY: $(addprefix cli-,$(ROUTERS_VJUNOS))
$(addprefix cli-,$(ROUTERS_VJUNOS)): cli-%: platform-cli-%

.PHONY: $(addprefix get-dev-config-,$(LOG_ROUTERS))
$(addprefix get-dev-config-,$(LOG_ROUTERS)):
	docker run $(INTERACTIVE) --rm --network container:$(TESTENV)-sweave ghcr.io/stratoweave/ncurl --host $(@:get-dev-config-%=%) --port 830 --username clab --password clab@123 get-config

.PHONY: test
test:
	$(MAKE) test-get-config

.PHONY: test-get-config
# NETCONF get-config (ncurl) from each switch; fails when one does not answer
test-get-config:
	$(MAKE) $(addprefix get-dev-config-,$(LOG_ROUTERS))

# The container log and NETCONF configuration of each switch, and the logs of
# dorsi: its output when run-background started it, and its log directory
.PHONY: save-logs
save-logs: $(addprefix save-logs-,$(LOG_ROUTERS))
	mkdir -p logs
	-docker cp $(TESTENV)-sweave:/dorsi.log logs/dorsi.log
	-docker cp $(TESTENV)-sweave:/logs logs/dorsi-logs

.PHONY: $(addprefix save-logs-,$(LOG_ROUTERS))
$(addprefix save-logs-,$(LOG_ROUTERS)):
	mkdir -p logs
	docker logs --timestamps $(TESTENV)-$(@:save-logs-%=%) > logs/$(@:save-logs-%=%)_docker.log 2>&1
	$(MAKE) get-dev-config-$(@:save-logs-%=%) > logs/$(@:save-logs-%=%)_netconf.log || true
