# Overlay identifiers (temporary)

StratoWeave has no resource allocator yet (planned for Q1 2027). Until it
has one, dorsi **derives** every identifier of the EVPN-VXLAN overlay from
names with a stable hash (32-bit FNV-1a). This page says what is derived, in
which scope it must be unique, how that is checked, and what this scheme
cannot do. It is a placeholder. It is not an allocator.

All of it is in one module, `src/dorsi/overlay_ids.act`. No other module
makes an overlay identifier, so the allocator can replace that module alone.

## What the scheme gives

* **Deterministic:** the same fabric gives the same identifiers on every run
  and after a restart, with nothing stored.
* **Stable:** adding or removing a network, VRF or server leaves the
  identifiers of the others as they are, so a change never renumbers a
  running service.
* **Checked, not guaranteed:** two names can hash to the same value. Every
  identifier that must be unique is checked when the fabric is validated
  (`dorsi.overlay.validate_overlay`), and a clash rejects the whole fabric
  with the reason. A network or VRF can then be given its own `vni`, from
  which its other identifiers follow, or its own `vlan`; a dual-homed server
  its own `esi`.

## The identifiers

| Identifier | Derived as | Unique in | Checked |
| --- | --- | --- | --- |
| L2 VNI | `10000 + h(fabric/tenant/network) % 990000`, or the `vni` of the network | fabric, with the L3 VNIs | yes |
| L3 VNI | `1000000 + h(fabric/tenant/vrf) % 900000`, or the `vni` of the VRF | fabric, with the L2 VNIs | yes |
| EVI | `VNI % 65535 + 1`, also the vxlan-interface index on SR Linux | fabric | yes |
| Route target | `target:<h(fabric) % 65535 + 1>:<VNI>`, shared by the leaves of a network or VRF | network or VRF | through the VNI |
| Route distinguisher | `<VTEP of the leaf>:<EVI>` (type 1) | leaf and network or VRF | through the EVI |
| Internal VLAN | `200 + h(vlan/<VNI>) % 800`, on EOS and vJunos, and for the L3 VNI on NX-OS, or the `vlan` of the network or VRF | leaf | yes |
| IRB index | `EVI % 9999 + 1`, `irb0.<index>` on SR Linux | leaf | yes |
| ESI | type 0, `00:<8 hash bytes of fabric/server>:01`, or the `esi` of the server's `connectivity` | fabric | yes |
| LACP system ID | `02:<5 hash bytes of lacp/fabric/server>`, shared by both leaves of a server | server | no |
| LACP admin key | `h(fabric/server) % 65535 + 1` | server | no |
| LAG | `lag<n>` (`Port-Channel<n>`, `ae<n>`, `po<n>`), n the lowest port number of the server on the leaf | leaf | yes |

The route target is shared and not `AS:VNI` per leaf: with eBGP every leaf
has its own AS number, so a route target each leaf derives from its own AS
would not match on the others (RFC 8365, section 5.1.2.1).

The **VTEP** of a leaf is not an overlay identifier: it is its loopback, which
the underlay (`ip-fabric`, `src/dorsi/underlay.act`) derives from the switch
id, together with the AS numbers and link addresses, and advertises in eBGP.
The overlay reads it there (`underlay.vtep_address`) and derives nothing of
the underlay.

## Limits

* **A clash is found late.** It shows only when the network or server that
  causes it is added, and the user has to resolve it by hand.
* **Resolving a clash by VNI renumbers a service.** Setting the `vni` of a
  network changes its VNI, EVI, route target, route distinguishers, internal
  VLAN and IRB index, which interrupts it on every leaf. A clash of internal
  VLANs is resolved without that by setting the `vlan` of the network or VRF
  (2 to 1000), which changes the VLAN only, and only on the switches that
  bridge in it. A clash of ESIs, or an ESI to keep from an earlier system, is
  set with the `esi` of a dual-homed server.
* **The internal VLANs are few.** 800 values per leaf make a clash likely
  once a leaf has a few dozen networks: about 1 in 3 with 25 networks on one
  leaf. A VLAN only has to be unique on its leaf, but the hash cannot know
  which VLANs a leaf already uses.
* **Nothing is reserved.** A VNI or route target in use by something outside
  dorsi (another fabric in the same EVPN domain, a DCI) is not seen. The
  route target embeds a hash of the fabric name, not an AS number anyone
  owns.
* **Names are identity.** Renaming a tenant, network, VRF, server or fabric
  renumbers everything derived from it. Changing a switch id renumbers its
  VTEP and route distinguishers.
* **The LACP identity is not checked.** A clash of two 40-bit system IDs on a
  leaf is very unlikely and is not looked for.

## Replacing it

An allocator needs state that the hash does without: pools with a scope
(fabric for VNIs, EVIs and ESIs; leaf for internal VLANs, IRB indexes and
LAGs), claims kept per owner (fabric, tenant, network, server, leaf), and
their release when the owner goes. To move to it without renumbering a
running fabric, the identifiers in use today can be its first claims.

Open questions for the discussion with bdolenc (StratoWeave):

1. Where do allocations live: in a layer of their own that the CFS reads, or
   inside the CFS transform through an API, and is a transform allowed to wait
   for one?
2. How is an allocation released when its owner is deleted, and how long is
   a released value kept back before it is reused?
3. Should the user be able to pin a value (as `vni` today), and what happens
   when a pinned value is already claimed?
4. Are pools per fabric, or global, for a fabric that joins others in one
   EVPN domain (route targets, VNIs)?
5. Should the internal VLAN be allocated per leaf, the scope it needs,
   instead of one per network across the fabric?
6. Migration: are the identifiers derived today imported as existing claims?
