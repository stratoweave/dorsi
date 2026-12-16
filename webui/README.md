# DORSI Web UI

The DORSI Web UI is a SvelteKit application built as a static SPA and
embedded into the `dorsi` binary: the StratoWeave HTTP server serves the UI
on the same port as the APIs (80 by default), with an `index.html` fallback
for client-routed pages. There is no separate Web UI container or server.

## Test Environments

Choose an environment under `test/` and run its Make targets from the
repository root. For example:

```bash
TESTENV=test/fabric-3stage
make -C "$TESTENV" start
```

The `sweave` container publishes the DORSI HTTP port on
<http://localhost:3000>; the Web UI appears there as soon as DORSI is
running inside `sweave` (`make -C "$TESTENV" tutorial` does all of it). Set
`WEBUI_PORT` to change the host port.

```bash
make -C "$TESTENV" stop
```

## Local Development

Install [Bun](https://bun.sh/), the version in `.bun-version`, and the
frontend dependencies:

```bash
cd webui
bun install --frozen-lockfile
cd ..
```

With the selected test environment running, start Vite:

```bash
make -C "$TESTENV" dev-webui
```

Vite serves <http://localhost:5173> (`WEBUI_DEV_PORT`), proxies API requests
to the running `sweave` container (`STRATOWEAVE_API_ORIGIN`), and reloads
changes under `webui/src`. The embedded UI at `WEBUI_PORT` is unaffected.

```bash
make -C "$TESTENV" stop-dev-webui
```

Run checks and builds from `webui/`:

```bash
bun run check
bun run build
```

## Embedded Assets

The production UI ships inside the dorsi binary. The build in `build/` is
committed, and `acton build` embeds its files in the derived module
`dorsi.webui_assets` (`files`: URL path -> file content), as `Build.act` says
under `derived_modules`. After changing the UI, build it and commit `build/`:

```bash
make gen-webui   # checks and builds webui/ into webui/build/
```

`build:demo` writes the demo into the same `build/`: run `make gen-webui`
again before you commit. CI builds the UI with the Bun of `.bun-version` and
fails when the result differs from the committed `build/`. The bundle
differs between Bun versions, so build it with that one.
Binary files such as images are inlined into the bundle: the logo is
imported in Svelte and inlined as a data URI via `assetsInlineLimit` in
`vite.config.ts`.

## Demo

The static demo uses in-memory sample data and does not require DORSI:

```bash
cd webui
bun run build:demo
PUBLIC_DEMO=1 bun run dev
```

`build:demo` writes the deployable static site to `build/`. Demo mode powers
the [interactive tour](https://www.stratoweave.org/tutorials/exploring-the-webui/).
