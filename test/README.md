# DORSI Tests

## Labs
This repository contains [Containerlab](https://containerlab.dev/)-based
labs/development environments which you can run:
* **[fabric-3stage](fabric-3stage/README.md)** and **[fabric-5stage](fabric-5stage/README.md)**
  are IP fabric labs of Nokia SR Linux switches and servers (3-stage and 5-stage Clos).
  * `fabric-3stage` needs about 9 GB of memory and has been run. `fabric-5stage`, ten
    switches, needs much more; it has been run on an x86_64 lab host.
* **[fabric-3stage-mixed](fabric-3stage-mixed/README.md)** is `fabric-3stage` with leaf3
  and spine2 running Arista cEOS. Its image is the private package
  `ghcr.io/stratoweave/ceos`; without access to it, import it by hand.
* **[fabric-5stage-mixed](fabric-5stage-mixed/README.md)** is a five-stage fabric of
  SR Linux and cEOS cut down to five switches, which fits in about 8 GB. It has been run.
* **[fabric-5stage-srl](fabric-5stage-srl/README.md)** is the same five-switch fabric all
  on SR Linux, with the EVPN-VXLAN overlay through the super-spine.
* **[fabric-3stage-mixed-n9kv](fabric-3stage-mixed-n9kv/README.md)** is `fabric-3stage`
  with leaf2, leaf3 and spine1 running Cisco Nexus 9300v. It needs an x86_64 host
  with KVM and a vrnetlab image built from the qcow2. It has been run.
* **[fabric-3stage-mixed-vjunos](fabric-3stage-mixed-vjunos/README.md)** is
  `fabric-3stage` with leaf2, leaf3 and spine1 running Juniper vJunos-switch. It
  needs an x86_64 host with KVM and nested virtualization. It has been run.
* **[fabric-3stage-mixed-all](fabric-3stage-mixed-all/README.md)** has a leaf of each
  of the four vendors and three spines, NX-OS, vJunos-switch and cEOS. It needs
  the images of the three labs above. It has been run.

The SR Linux image (`ghcr.io/nokia/srlinux`) is public, no account or license is
needed.

## CI

CI runs `fabric-3stage` and `fabric-5stage-srl`, the labs of SR Linux only,
on x86_64 and aarch64 runners
([lab-test.yml](../.github/workflows/lab-test.yml)): on every push, with the
dorsi of the commit, and every day with dorsi built on the newest Acton and
StratoWeave ([upstream-check.yml](../.github/workflows/upstream-check.yml)).
On every push it also runs `fabric-3stage-mixed` (SR Linux and Arista cEOS)
with `ip-fabric-overlay.xml`. Its cEOS image is private, so pull requests
from forks do not run it. On every push to `main` it also runs
`fabric-3stage-mixed-all` (all four vendors, with `ip-fabric-routed.xml` and
`make check-all`) on the self-hosted runner with the `VM-Host` label, since
NX-OS and vJunos are VMs ([lab-test-vm.yml](../.github/workflows/lab-test-vm.yml)).
That machine also runs labs by hand, so CI runs a copy named
`ci-fabric-3stage-mixed-all` on 172.31.143.0/24 with the Web UI on port 3190.
The same steps by hand, in a lab directory:

```sh
make start wait            # the lab, until each switch answers NETCONF
make copy run-background   # dorsi with ip-fabric.xml and a database, log in /dorsi.log
make test-get-config       # NETCONF get-config from each switch
make wait-overlay          # check-overlay until it passes, at most 300 s
make check-overlay
make check-api             # NETCONF and RESTCONF; fabric-3stage also adds a network and is refused a wrong one
make check-restart         # dorsi restarts under traffic: no reply lost, no switch changed
make save-logs             # switch logs and configurations, dorsi logs, in logs/
```

Each push also runs the tests under the GC write-barrier checker
(`acton test --gc-check`) and dorsi for 60 s with `ACTON_GC_CHECK=1`.

### Container image path

You may override the container image path of the DORSI images by setting the
`IMAGE_PATH` environment variable to a prefix pointing to a private registry. If
the images only exist locally on your machine without a registry prefix, set
`export IMAGE_PATH=`.
