### Development

Development happens on `main`, and pull requests target `main`.

The StratoWeave platform and the Acton language are in active development and
often change in ways that are not backwards compatible. dorsi follows them:
`main` pins StratoWeave in `Build.act`, a monthly release such as `v26.12`
when that has what dorsi needs, else a newer commit, and is built and tested
with the Acton *tip* release. The *stable* Acton release may not compile it (`stable`
always does, see below). Use the
Acton release that the pinned StratoWeave needs (its `CHANGELOG.md` says which,
under *Compatibility Notes*).

#### The stable branch

`stable` is the newest commit of `main` that passed the whole
[Test](../.github/workflows/test.yml) workflow, labs included, on Acton *tip*,
and that also builds and passes `acton test` on the newest Acton *release*,
with the StratoWeave pinned in its `Build.act`. After each such Test run on
`main`, the [Advance stable branch](../.github/workflows/advance-stable.yml)
workflow builds and tests the commit on the Acton release and, if that passes,
fast-forwards `stable` to it. So `stable` only ever has commits of `main` that
passed CI, and it builds with an Acton release. Its StratoWeave is the one
`main` pins: a release while `main` pins one. Once a day the workflow tries
again with the newest tested commit of `main`, so a new Acton release that
builds dorsi again moves `stable` without a push to `main`. Use `stable` for a
dorsi that works.

To put `stable` on a commit of `main` by hand, run that workflow with the
commit; Test must have passed on it.

`stable` only moves by fast-forward from `main`, so it takes no pull requests.
[Retarget stable pull requests](../.github/workflows/retarget-stable-prs.yml)
moves a pull request opened against `stable` to `main` and says why in a
comment.

Test runs on `stable`, and on pull requests to it, with the Acton release
instead of tip.

GitHub runs these two workflows (`workflow_run` and `pull_request_target`) from
the default branch, so a change to them takes effect once it is there.

#### CI

[Test](../.github/workflows/test.yml) runs on every push, and on pull requests
from forks (a pull request from a branch of this repository is tested by the
push of that branch):

* `build-and-test`: `acton build` and `acton test` (the generated
  configuration of every vendor against `snapshots/`, the validation, live
  changes on mocked devices).
* `webui-assets`: `webui/build`, which the dorsi binary embeds, is built from
  the current `webui/` sources (`make check-webui-source`). Run `make gen-webui`
  after changing the web UI and commit `webui/build` and
  `webui/build.source-sha256`.
* `gc-check`: the tests under the GC write-barrier checker, and dorsi for 60 s
  with `ACTON_GC_CHECK=1`.
* `lab-test`: the SR Linux labs `fabric-3stage` and `fabric-5stage-srl` on
  x86_64 and aarch64, through [lab-test.yml](../.github/workflows/lab-test.yml):
  the overlay, the northbound APIs and a restart of dorsi under traffic, see
  [test/README.md](../test/README.md#ci).
* `lab-test-ceos`: `fabric-3stage-mixed` (SR Linux and Arista cEOS) on both
  architectures, on pushes only: the cEOS image is a private package.
* `lab-test-vm`: `fabric-3stage-mixed-all`, all four vendors (SR Linux, Cisco
  NX-OS, Juniper vJunos-switch, Arista cEOS), on pushes to `main` only, through
  [lab-test-vm.yml](../.github/workflows/lab-test-vm.yml). NX-OS and vJunos are
  VMs, so it runs on the self-hosted runner with the `VM-Host` label (x86_64
  with KVM), never for a pull request: the repository is public.

[Newest Acton and StratoWeave](../.github/workflows/upstream-check.yml) runs
every day at 06:00 UTC and by hand. It upgrades the dependencies to their
newest commits in its own checkout, then builds, tests and runs the same labs.
It commits nothing: a red run says that the next StratoWeave upgrade of dorsi
needs work.

The images of Arista cEOS, Cisco NX-OS and Juniper vJunos-switch cannot be
published: they are private packages under `ghcr.io/stratoweave` (`ceos`,
`n9kv`, `vjunos-switch`) that give this repository read access. The other labs
with them run by hand (see [test/README.md](../test/README.md)).
