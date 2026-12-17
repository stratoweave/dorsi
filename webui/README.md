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

The login page asks for a login: `admin`/`admin`, the bootstrap user that
the test environments start DORSI with. See
[Users and logins](https://github.com/stratoweave/stratoweave/blob/main/docs/operations/users.md)
in the StratoWeave docs for other users.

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
under `derived_modules`. After changing the UI, build it and commit `build/`
and `build.source-sha256`:

```bash
make gen-webui   # checks and builds webui/ into webui/build/
```

`gen-webui` writes the sha256 of the sources (every file under `webui/` that
git tracks or would track, but `build/`, Markdown files and the demo) to
`build.source-sha256`. CI
(`make check-webui-source`) fails when the sources have changed since, so a
release never embeds a stale UI. It cannot compare `build/` itself: the
bundle differs between machines, even with the same Bun (the numbering of
its pages). CI uses the Bun of `.bun-version`; use that one too.

Binary files such as images are inlined into the bundle: the logo is
imported in Svelte and inlined as a data URI via `assetsInlineLimit` in
`vite.config.ts`.

## Login

DORSI serves the UI only after a login, and keeps the login in a session
cookie that the browser sends with every request (`src/lib/core/login.ts`).
A `401` sends the tab to the login page, which comes back after the login.
The header shows the user from `/access`, and Log out posts to `/logout`.
The login page is `build/login.html`, which `vite.login.config.ts` builds
from `src/login.html` and `src/login.css`. DORSI serves it without a
login, so it can load no other file: the build puts the CSS in the page, and
the fonts and the logo in the CSS. The demo has no login.

## Demo

The demo is the same UI on data captured from a DORSI lab, without DORSI or
switches: a mock in `src/lib/demo` answers every API request in the browser
and keeps changes in memory until "Reset data". It has a short guided tour.

```bash
cd webui
PUBLIC_DEMO=1 bun run dev   # http://localhost:5173
bun run build:demo          # the static site, in build-demo/
```

`build-demo/` is self-contained and uses relative paths: copy it to any web
server directory. The normal build leaves the demo out (`vite.config.ts`
puts stubs in its place), so the demo is not in the dorsi binary, and
changing it needs no `make gen-webui`.

The data in `src/lib/demo/fixtures/lab` comes from
`test/fabric-3stage-mixed-all` (four vendors). To refresh it from a running
lab (only GET requests; passwords are masked):

```bash
rm -rf src/lib/demo/fixtures/lab
scripts/capture-demo-data.sh http://127.0.0.1:3000 src/lib/demo/fixtures/lab
```

What the mock does: RESTCONF GET, PUT and DELETE of switches, links and
servers, and PATCH of `/restconf/data` in JSON or XML (such as
`test/fabric-3stage/demo-add-network.xml`). Each change is checked first by
`src/lib/demo/validate.ts`, a port of the checks of `src/dorsi/underlay.act`
and `src/dorsi/overlay.act` with their messages (not those that need derived
VNIs or internal VLANs), and refused as a whole like DORSI does: status 500,
`fabric dc1 is invalid:` and every reason. A valid change keeps a new network
on the leaves of its servers, and each touched switch logs a `sent`. The
device configurations and layers stay as captured. "Try a change" in the demo
bar loads one valid and two refused examples (`src/lib/demo/examples.ts`)
into Apply Config. When you change a check in `src/dorsi`, change it there
too.
