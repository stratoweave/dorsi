
# Release builds are optimized and typically run faster.
# Override with `RELEASE=` for a debug build.
RELEASE ?= --release

.PHONY: build
build:
	acton build $(RELEASE) $(DEP_OVERRIDES) $(TARGET)

.PHONY: build-ldep
build-ldep:
	$(MAKE) build DEP_OVERRIDES="--dep netconf=../netconf --dep stratoweave=../stratoweave --dep yang=../acton-yang --dep actmf=../actmf --dep http_router=../http-router"

.PHONY: build-linux-x86_64
build-linux-x86_64:
	$(MAKE) build TARGET="--target x86_64-linux-gnu.2.27"

.PHONY: build-linux-aarch64
build-linux-aarch64:
	$(MAKE) build TARGET="--target aarch64-linux-gnu.2.27"

.PHONY: build-macos-aarch64
build-macos-aarch64:
	$(MAKE) build TARGET="--target aarch64-macos"

.PHONY: build-linux-aarch64-ldep
build-linux-aarch64-ldep:
	$(MAKE) build DEP_OVERRIDES="--dep netconf=../netconf --dep stratoweave=../stratoweave --dep yang=../acton-yang --dep actmf=../actmf --dep http_router=../http-router" TARGET="--target aarch64-linux-gnu.2.27"

.PHONY: test
test:
	acton test $(DEP_OVERRIDES)

test-ldep:
	$(MAKE) test DEP_OVERRIDES="--dep netconf=../netconf --dep stratoweave=../stratoweave --dep yang=../acton-yang --dep actmf=../actmf --dep http_router=../http-router"

# The sha256 of the web UI sources: every file under webui/ that git tracks or
# would track, but the build, the Markdown docs and the demo (not in the
# embedded UI). The bundle differs between
# machines (the numbering of its pages, even with the same Bun), so CI cannot
# compare webui/build with a fresh build; it compares this with what
# gen-webui wrote.
webui_source_sha256 = git ls-files -z --cached --others --exclude-standard -- webui \
		':!webui/build' ':!webui/build.source-sha256' ':!webui/*.md' \
		':!webui/src/lib/demo' ':!webui/scripts/capture-demo-data.sh' ':!webui/scripts/patch-demo-fallback.mjs' \
	| LC_ALL=C sort -z | LC_ALL=C xargs -0 shasum -a 256 | LC_ALL=C shasum -a 256 | cut -d ' ' -f 1

# Rebuild the web UI into webui/build (committed), which the dorsi build
# embeds as the derived module dorsi.webui_assets, and write the sha256 of
# its sources to webui/build.source-sha256 (committed too). Requires bun.
.PHONY: gen-webui
gen-webui:
	rm -rf webui/build
	cd webui && bun install --frozen-lockfile && bun run check && bun run build
	$(webui_source_sha256) > webui/build.source-sha256

# Fails when webui/ has changed since gen-webui built webui/build
.PHONY: check-webui-source
check-webui-source:
	@want=$$($(webui_source_sha256)); have=$$(cat webui/build.source-sha256 2> /dev/null); \
	if [ "$$want" != "$$have" ]; then \
		echo "webui/build is not built from the current webui/ sources:"; \
		echo "run make gen-webui and commit webui/build and webui/build.source-sha256"; \
		exit 1; \
	fi; \
	echo "webui/build is built from the current webui/ sources"

.PHONY: pkg-upgrade
pkg-upgrade:
	acton pkg upgrade

.PHONY: check-dep-consistency
check-dep-consistency:
	@python3 scripts/check_dep_consistency.py

.PHONY: download-release
download-release:
	@if [ "$$(uname -s)" = "Darwin" ]; then \
		echo "Note: Downloading Linux binary for use in container (e.g., Colima)"; \
	fi; \
	ARCH=$$(uname -m); \
	if [ "$$ARCH" = "arm64" ]; then ARCH="aarch64"; fi; \
	RELEASE_FILE=dorsi-linux-$$ARCH.tar.gz; \
	echo "Downloading $$RELEASE_FILE from GitHub..."; \
	mkdir -p out/bin; \
	if ! curl -L -f -o /tmp/$$RELEASE_FILE https://github.com/stratoweave/dorsi/releases/download/tip/$$RELEASE_FILE; then \
		echo "Error: Failed to download $$RELEASE_FILE - this platform may not have a pre-built release"; \
		exit 1; \
	fi; \
	echo "Extracting binary..."; \
	tar -xzf /tmp/$$RELEASE_FILE -C out/bin/; \
	chmod +x out/bin/dorsi; \
	rm /tmp/$$RELEASE_FILE; \
	echo "Download complete: out/bin/dorsi"
