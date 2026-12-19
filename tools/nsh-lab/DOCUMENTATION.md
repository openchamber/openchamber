# Install and verify the NSH lab

Use a private account on each worker. Lab authors share that account and trust
the code and validators they run. Use synthetic fixtures only. Keep real
sessions, browser profiles, credentials and production endpoints off the stand.
Run browsers and load tests on dedicated workers with an approved test window.

## Prepare the machine map

Start in the complete `tools/nsh-lab` source directory. The macOS client
requires Python 3.9 or newer. Use `/usr/bin/python3` for the commands below
on macOS, as the launcher does. Use Python 3.11 or newer on workers. Keep
assertions enabled. Preserve LF line endings and Unix executable
bits when copying sources. Obtain the release from a trusted channel: the
inventory detects drift but does not authenticate the publisher.

```sh
python3 -B deploy.py verify --source
umask 077
mkdir -p "$HOME/.config/nsh-lab"
export NSH_LAB_CONFIG="$HOME/.config/nsh-lab/machine.json"
cp -n config/machine.example.json "$NSH_LAB_CONFIG"
```

Edit the external file before installing. Set `local` to the role for this
machine. Keep `machines.local` undefined. Each field is a string. Use direct
absolute paths, with no shell variables or `~`. Use short paths without spaces
for Linux lab roots: forwarded Unix socket paths have length and character
limits. The account must be able to create the new `root` in its existing
parent. Keep `base`, `proof`, state and configuration separate from the source
and installation. Use a different root for each independent stand.

* `client` runs the macOS commands. `bb` runs the shared store, work leases,
  live service and integrated native checks. Only a process with `local` set to
  `bb` in the matching installation may take the local BB route.
* `gallery` and `replay` build proof candidates on their workers. `servers`
  and `capture` use separate synthetic environments. Roles sharing a host
  can use the same alias and root; include all their required fields under
  that host's local role. `native` and `windows` support separate native jobs.
* `ssh` is an existing OpenSSH Host alias with the account and identity
  configured by the operator. Verify host keys first. The client needs the
  aliases and installed roots for its targets. Each remote process reads its
  own map at `~/.config/nsh-lab/machine.json` unless its environment supplies
  an absolute `NSH_LAB_CONFIG`. A local override does not travel over SSH.
  SSH clients and cleanup hold the same private directory lock through
  publication and removal of socket names, including nested arenas. A waiter
  rejects a replaced scope after locking. The exit request uses a private
  hard link to the verified socket. The final identity check and unlink are
  separate system calls: processes running as the same Unix account must
  respect the scope lock.
* `root` is the installed lab, `proof` holds the worker toolchain and prepared
  inputs, and `base` is the read-only `e48fb08b` source. `deps` is a prepared
  dependency tree. Set `chrome`, `bundle`, `drive` and `reactRef` to the
  paths required by the corresponding modules. Keep the native job directory
  `nativeState` separate. The optional `stage` identifies a separate installed
  lab root for the BB staging helper.

Check a field with `python3 -B integration/machine.py local root`. Python
callers add the installation's `integration` directory to `sys.path`, then
use `from machine import setting` and `setting("bb", "root")`. Missing fields
fail when requested. The machine map contains no private key material.

## Install a fresh copy

```sh
export LAB="$(python3 -B integration/machine.py local root)"
python3 -B deploy.py install
cd "$LAB"
python3 -B deploy.py verify
```

`install` requires the exact source inventory and refuses an existing target.
It copies the listed files, verifies their hashes and creates `live/runs`.
`verify` permits generated files beside the installed sources. Use `--source`
only on a clean distribution. To update, install into a fresh directory,
verify it, drain existing leases and change the machine maps together.
Retain the old map and installation for rollback. Never merge running stores.

For a private subset, use `python3 -B deploy.py install --module live --module replay`
with a separate external map. Check it with
`python3 -B deploy.py verify --module live --module replay`. The launcher,
documentation, config example and integration scripts always accompany selected
modules. Selecting either `live` or `bootstrap` includes both. Include other
adapters explicitly if the test uses them. The full
inventory travels with each subset so a full verification reports missing
modules instead of treating a partial installation as complete.

On Windows use Python 3 from PowerShell, set `$env:NSH_LAB_CONFIG` to the
external map, choose `local: windows` and run the same `deploy.py` commands.
Use [native/windows](native/windows/) for the Windows build, guard and probe.
Windows installs verify file hashes; Unix executable bits apply on POSIX hosts.
Only `windows` uses `msvc`, `kits`, `rustup`, `gitBin` and `vsDevCmd`.
`msvc` points at the versioned compiler directory and `kits` at the versioned
SDK `Lib` directory containing `ucrt` and `um`. Linux native jobs use the
Rust toolchain under `local.proof/tools/.rustup`.

## Prepare worker inputs

On BB run these commands from the installed directory, replacing `ABSOLUTE_DIR`
with the absolute directory of approved offline inputs. It contains `base/`,
`integration/base-e48fb08b.tar.gz`, and `proof/` with `tools/` (including
`bin/opencode`), `inputs/` and `react-ref/`. Bootstrap provisions the shared
kit. Follow each adapter's README for its runtime, fixtures, generated files
and staging. On the trusted source machine, run
`python3 -B bootstrap/bootstrap.py digest --inputs ABSOLUTE_DIR` before
transfer. Set `proofSha256` on the active machine role to that 64-character
lowercase hex digest. Replace the all-zero example. This covers the incoming
`proof/` before bootstrap adds the fixture modules and `packet.env`. Deliver
the expected digest independently of the input bundle. On the worker:

```sh
python3 bootstrap/bootstrap.py install --inputs ABSOLUTE_DIR
python3 bootstrap/bootstrap.py verify
./lab live preflight
```

The bootstrap commands report JSON on success. Treat a nonzero exit, missing
asset, digest mismatch or different active engine identity as a failed setup.
Keep the pinned hashes in `live/setup.sh`. Verify the base independently with
`python3 integration/export_base.py e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4 "$(python3 integration/machine.py local base)"`.
Full installation copies the pinned archive into `local.root/integration/`
for [handoff](handoff/README.md). On gallery and replay workers it also
installs the adapter's web tree and manifest. No binaries or project
snapshots ship in the source inventory.

For live alone, run `python3 -B bootstrap/bootstrap.py install-live --inputs ABSOLUTE_DIR`
with only `base/` and `proof/`. Keep the inputs, deployed sources, installation
receipt and configuration under operator control. Before host startup,
`verify-live` checks critical file metadata and pinned assets. Each lease
uses `verify-node` for Node and its parser. These checks require the receipt
created by installation. Only a full kit supports the full offline `verify`,
which rehashes inputs and checks the archive and role-specific web copies.

The Linux live worker needs Bash, GNU coreutils, util-linux, iproute2, jq,
curl, a systemd user manager, cgroup v2 and unprivileged Bubblewrap with user
namespaces enabled. Run `python3 -B live/check-boundary.py --linux` as the
worker. `live/isolate` refuses root and checks the worker UID and GID,
capabilities, PID namespace and loopback-only network before starting the
stand. If this fails, use another approved worker. Never grant sudo access to
the launcher, a shell or `unshare`. The worker account retains filesystem
access, including writable run directories and local sockets. The proof and
base mounts are read-only. Run only trusted code on a dedicated account.
`preflight` checks identity without starting Chrome. `health` and `machines`
check adapter executables only. Neither verifies the complete installation.

For shared proof signatures generate a distinct signing key on each proof
worker. Run the following beside the external map, once per new worker:

```sh
cd "$(dirname "$NSH_LAB_CONFIG")"
mkdir -m 700 probe-identity
ssh-keygen -q -t ed25519 -N '' -f probe-identity/ed25519
```

Verify each public key independently. On BB create `trusted-probes` beside
the machine map. Write `gallery.signers` and `replay.signers` there using
`ROLE ssh-ed25519 PUBLIC_KEY` with the matching role name and public key.
Restrict writes to the owner. Never transfer the private keys. The assessment
binds the signature to the current attempt, run and candidate.

## Check each route

* Run `./lab machines` from the client. Check every assigned adapter.
  Then follow [START](START.md) for an edit and [README](README.md) for
  shared composition, full checks and confirmation.
* [Live](live/README.md) documents browser isolation, cold restore and replay.
  The [handoff runner](handoff/README.md) checks labelled frames and leases.
* [Gallery](gallery/README.md) prepares search and rendering. [Replay](replay/)
  contains the scenario runner and the separate Drive 2.6.0 check:
  `bash replay/drive/drive-260-run.sh UNIQUE_OUTPUT plain` or `paragraphs`.
* [Native](native/) covers core scenes and window probes. [Capture](capture/README.md)
  records React flows. [Servers](servers/README.md) runs disposable databases.
  [Transport](transport/) checks SSH behaviour.

Run `python3 -B integration/prove-install.py` from the source tree for the
local deployment checks. It uses a temporary synthetic map with no SSH calls.
Pass `--parser /absolute/path/to/@babel/parser` with version 7.29.0 and
Node 24 available to compare both relocated runtimes and test that a preload
in `NODE_OPTIONS` stays inert. The upstream reviewed live tree had identity
`3c04b33582c5f33bb2c6d6f28a42495432158570991ee3d55d093b3ce3f2fd4e`.
The 27 files in the portable runtime produce
`2688d446aa10bf9082fb8e61b06530d1471daeefff89b67c88cf5f96b6039a58`.
Run `python3 -B integration/prove-adapter-ownership.py` to check receipt
ownership, `python3 -B integration/prove-load-remote.py` for workload
routing and `python3 -B integration/prove-tail-controls.py` for admission,
scope replacement and recovery.
Run `python3 -B integration/prove-check-permits.py` from the full distribution
to exercise gallery controls, parallel live previews, minimization and rejected
retries with inert rendering. During a compose check the launcher holds a
process-owned byte lock on `active-check.json`. Its position binds the scope,
candidate, directories, log, owner and selection to that attempt. A copied
receipt or a matching working directory alone cannot authorize a check.
The browser, worker bootstrap, native builds and cross-host checks are separate.

## Update the inventory

After reviewing changes to the source tree, run `python3 -B deploy.py inventory`
on POSIX. Save the JSON outside the source directory, review the path and
hash changes, then replace `sources.json` with that output. Run
`python3 -B deploy.py verify --source` again. Never build an inventory from a
working installation, a machine backup or a directory with generated outputs.
