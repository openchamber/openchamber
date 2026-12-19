# Offline worker installation

Run from the new lab that `deploy.py install` created. Use the same external
machine map throughout. `local.root` must point directly to this installed lab.
`local.base` and `local.proof` must be **absent**, with existing private
parents owned by the installer with mode 0700. Use separate absolute paths without symlink components for all roots.
The installer needs Python 3.9+ and exclusive rename support (Linux with
glibc or macOS). The proof tools target Linux x86-64.

On a trusted source machine, after independently qualifying all components,
run `python3 -B bootstrap/bootstrap.py digest --inputs /srv/nsh-kit`.
Send its `proofSha256` through a separate authenticated channel and put it
in the destination's external local machine entry. Never authorize a new
hash just because an untrusted transfer produced it. The hash covers relative
file names, modes, link targets and all file bytes in the three input trees.
Preserve modes and links during transfer. Both input and staged digests
must match before any kit executable can be used.

```sh
python3 -B bootstrap/bootstrap.py install --inputs /srv/nsh-kit
python3 -B bootstrap/bootstrap.py verify
```

Success prints one JSON object with `ok: true` and exits 0. Errors go to
stderr. Verification never runs inputs, downloads files, sources shell text
or writes a cache. Run `python3 -B bootstrap/check.py` for small synthetic
publication and failure controls. It does not qualify a real worker.

## Supply a trusted, offline kit

The input directory contains:

* `base/`: the complete read-only export of tree
  `e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4`, including executable bits,
  relative links and `._index.tsx`. Verify with `integration/export_base.py
  TREE ABSOLUTE_DIR`. Extract the trusted archive using Python on macOS;
  AppleDouble handling in some tar tools discards tracked files.
* `integration/base-e48fb08b.tar.gz`: SHA-256
  `de79fc15c22db656a20b29639423c03d8ace30b2b52f0d7a65521a08f2e768af`.
  The installer copies these exact bytes to the installed `integration/`
  for handoff. It never extracts an untrusted archive.
* `proof/`: only the three trees below. Supply independent directories,
  with relative links resolving inside their respective trees. Materialize
  any links to a former worker's caches. Exclude user profiles, runtime
  state, credentials, build caches and configuration.

Paths relative to `proof/`:

```text
tools/usr/bin/node
tools/.bun/bin/bun
tools/opt/google/chrome/chrome
tools/bin/opencode
react-ref/packages/web/dist/index.html
react-ref/packages/web/scripts/register-server-sources.mjs
react-ref/packages/web/bin/cli.js
inputs/minute-loop/live_bundle
inputs/seal-chat/proofs/ref-e48fb08b/node_modules/
inputs/seal-chat/proofs/ref-e48fb08b/packages/ui/node_modules/
inputs/seal-chat/proofs/ref-e48fb08b/packages/nsh/.nsh/rust-describe/description.json
inputs/seal-final/archive/e48fb08b/logs/web-files.sha256
inputs/seal-final/archive/e48fb08b/web/OpenChamber NSH Test/
```

Include the full Chrome distribution, React server, web build and runtime
dependencies. The reference's Bun layout needs `@babel/parser` and
`@babel/traverse` 7.29.0 and `pngjs` 5.0.0. The historically qualified
tools were Node 24.22.3, Bun 1.4.5 and Chrome 158.0.8127.88. Check their
provenance, host libraries, fonts and runtime versions separately. The
installer checks executable permissions and ELF architecture. It cannot
authenticate arbitrary operator-supplied binaries or prove they start.

Leave `inputs/portable-overflow-5d6412f57c/packet.env` and the six provider
modules under `inputs/seal-chat/proofs-e48fb08b/main13b/` absent. Bootstrap
writes quoted `NODE` and `REACT_ROOT` assignments for the final paths and
copies the fixture from `bootstrap/fixture`. OpenCode is relative to the
parent of `REACT_ROOT`. Keep these files private.

`live/setup.sh` fixes three SHA-256 identities: helper, description and web
manifest. Verification checks each listed web file and rejects additional
files and links. On `gallery`, full install also publishes `gallery/logs`
and `gallery/web`. On `replay` it publishes `replay/web-files.sha256` and
`replay/sealed`. Those destinations must be new. Each adapter's README
lists further requirements such as golden frames, generated catalogs,
resource manifests, native state and the replay driver.

## Trust and recovery

Use a trusted operator account and immutable inputs. Keep the installed
sources, machine map and `integration/bootstrap-receipt.json` under operator
control. No concurrent writers may change source, destination or parent
directories. Bootstrap validates private copies before exclusive publication.
A failed publish rolls back its own entries. Power loss can leave a subset
published. Inspect it offline and deploy to fresh paths. Never merge a new
kit into a used installation.

`verify` rehashes the base, archive, web and installed proof trees against
the pins and installation receipt. It reads every dependency file. Keep
mutable data outside `tools`, `inputs` and `react-ref`. An update or move
requires a new deployment.

For a standalone live worker use `install-live --inputs /srv/nsh-kit` with
`base/` and `proof/` only. It omits the handoff archive and adapter copies.
Full `verify` still requires them. From a private run directory invoke the
trusted `local.root/bootstrap/bootstrap.py` with the same external map:

* `verify-live` before a host starts checks the pins, fixture bytes, packet,
  package layout and file identities recorded at installation. The web
  manifest is hashed; `live/setup.sh` checks its contents at startup.
* `verify-node` before lease identity calculation checks Node and the parser
  package manifest and entry against device, inode, size and ctime. Both
  shortcuts rely on a protected receipt and unchanged trees. They skip
  recursive dependency hashes, base verification and web asset reads.
  Neither replaces full
  verification or protects against a writer controlling the receipt.

## Rebuild and qualify the helper

Use the unmodified engine archive at PAX revision
`24aaed6cad66d4456cbaae5145694dd9c1aafae0` as `source.tar.gz` and its
offline `cargo/registry` in a trusted donor directory. Supply the root of
the Rust 1.100.1 x86-64 Linux toolchain and a new private job path.
Keep inputs and the job outside `/tmp`. The script checks the archive,
lockfile and Rust example hashes, stages only `live_bundle.rs`, then builds
offline with two Cargo jobs under systemd and Bubblewrap. It needs 22 GiB
free disk and 12 GiB available memory. The comparison needs the prepared
gallery package including its original entry, fixtures and dependencies.

```sh
bash bootstrap/minute-loop/build-helper.sh /srv/donor /srv/rust-1.100.1 /srv/new-job
bash bootstrap/minute-loop/compare.sh /srv/gallery/work/packages/nsh /srv/nsh-proof/inputs/minute-loop/live_bundle /srv/new-job
```

The verified rebuild produced SHA-256
`a5e2db9e94130cc0dd777b442f9ce2701c4326ffdd30300ef383ecc11ee1abc7`.
Its ELF differs from the required `9cb95400…` helper. Embedded paths
differ, but the full cause is unknown. Never substitute this candidate
for the pinned binary. `comparison-private/comparison.json` checks JS bytes,
chunks, entry chunks, native exports and watch files for gallery, FormDock
and a private edit of its submit test ID. Only `form-dock.js` must change.
The two tools matched on those three inputs. This covers bundling only.

The optional minute-loop tools are separate from installation. Copy
`watch.mjs`, `bundle-out.sh` and the qualified `live_bundle` to a private
worker directory. Run `node watch.mjs ABSOLUTE_WRAPPER NSH_PACKAGE FIXED_SITE
PRIVATE_SITE` with a disposable site copy. The wrapper needs a user systemd
manager, Bash and `flock`, and runs in the worker's normal mount namespace.
For settings probes, set `NSH_STATES` to a new absolute directory outside
the lab and copy `minute-loop/states/*.mjs` into it. From `minute-loop/`:

```sh
python3 -B gen-cells.py '{"settings.test":{"nav":"Appearance","assert":["Theme"]}}'
python3 -B gen-recon.py '{"inspect":"Appearance"}'
python3 -B gen-settings-states.py /srv/synthetic/reach-recordings.json settings.appearance
```

The last command takes synthetic `state_key` and `recording.react` entries
with click steps and assertions. Generated probes open `/` on the synthetic
stand. No recorded sessions or generated probe batches ship here.
