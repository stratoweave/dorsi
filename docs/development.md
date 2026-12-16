### Development

dorsi has one branch, `main`, which is also the default branch. Pull requests
target `main`.

The StratoWeave platform and the Acton language are in active development and
often change in ways that are not backwards compatible. dorsi follows them:
`main` pins a StratoWeave commit in `Build.act` and is built and tested with the
Acton *tip* release. The *stable* Acton release may not compile it. Use the
Acton release that the pinned StratoWeave needs (its `CHANGELOG.md` says which,
under *Compatibility Notes*).

There is no `stable` branch. The [Advance stable branch](../.github/workflows/advance-stable.yml)
workflow only runs by hand; put its push trigger back if a branch for the
stable Acton release is wanted again.

#### CI

[Test](../.github/workflows/test.yml) runs on every push to `main` and on every
pull request:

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

[Newest Acton and StratoWeave](../.github/workflows/upstream-check.yml) runs
every day at 06:00 UTC and by hand. It upgrades the dependencies to their
newest commits in its own checkout, then builds, tests and runs the same labs.
It commits nothing: a red run says that the next StratoWeave upgrade of dorsi
needs work.

The labs of Arista cEOS, Cisco NX-OS and Juniper vJunos-switch need images that
cannot be published, and the last two an x86_64 host with KVM, so they run by
hand (see [test/README.md](../test/README.md)).
