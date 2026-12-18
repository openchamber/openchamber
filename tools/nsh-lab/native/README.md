# Native lab

The Mac client can save frames with Python 3.9.6. Core (`native.py`,
`graph.py`, `prove.py`), Linux builds and Windows artifact checks
(`windows/artifacts.py`) require Python 3.11+ for `hashlib.file_digest`.
The Linux launcher uses `/usr/bin/python3`.

Run `python3 -EsB native/portable.py` from the lab root with Python 3.11 or
newer. It uses temporary synthetic inputs, exercises path separation, recipe
keys, cache corruption, PNG transport, ZIP extraction and both Windows tree
checks. It needs no configured worker, Rust compiler, display or network.

On POSIX, `python3 -EsB native/receipt_controls.py` checks the shared
receipt contract in a temporary lab. Compose checks require the original
working directory and open output log. Previews bind the candidate and
manifest to the exact run. Standalone proof scripts create a private owner
marker under `nativeState`. Never export those bindings in a shell profile.
The compose proofs create temporary stores in `integration/workspaces`
and remove them on exit; grant write access to that runtime directory.

Everything else below needs a trusted machine and the matching external inputs.
Reserve a worker before a build, benchmark, capture or package run. These
commands execute native code with that account's permissions. Resource limits
do not isolate untrusted candidates.

## Installation inputs

Use the shared machine map described in `../README.md`. `NSH_LAB_CONFIG`
selects an absolute file outside the lab. Each worker reads its own map.
Set `local` to its role and provide absolute paths:

- `root`: this installed lab, containing `native/` and `integration/`.
- `base`: read-only sealed source for tree `ad80162f4a9542c5c01107b6ef5556d1a036c0e0`.
- `nativeState`: private, writable directory separate from the lab, base,
  proof and map. Create it before invoking Python directly. Keep it local to
  one worker. Use a separate state for the large packaging experiments.
- `proof`: Linux toolchain area or Windows seal workspace. See
  [Windows](windows/README.md) for the Windows layout.

Linux requires the qualified x86-64 Rust 1.100.1 toolchain under
`proof/tools/.rustup/toolchains`, GCC 13, and the saved Cargo build identified
by `ready.py` under `proof/native-cargo-cache`. `graph.py` prints the digest
of the currently resolved graph. A different digest requires requalification.
The kit, registered base, binaries, profiles and receipts stay outside this
repository. A source installation alone cannot reconstruct a sealed build.

## Core

From the lab root on Linux:

```sh
./lab native key
./lab native scene
./lab native --from-run "$RUN" scene --fixture "$PWD/native/split.json"
./lab preview --baseline --check "native=$PWD/native/lab"
```

`scene` sends layout operations to NSH Core with `ApproxTextEngine`, checks
frames, mount batch text updates and idle commits. A generic scene covers no
source paths. Only `scopes.json` can grant exact Core axis or split-shrink
coverage, subject to the verified candidate delta and all listed hashes.
The test does not run application TSX, the native extension or OS graphics.
Exit 1 means a scenario mismatch; exit 2 means setup or scope failed.
Compose supplies immutable sources and verified manifests. Never synthesize
these variables to skip verification.

A cache hit verifies the recipe and executable digest. A miss checks the
sealed graph before and after linking. Linux can replay supported patch edits
and compile Core and the scene into one incremental LLVM executable. `build`
uses a user systemd unit with four CPU equivalents, 8 GiB RAM, no swap and a
deadline. `scene --relink` replaces a damaged entry. The lock protects staging,
three runner slots and the 1 GiB incremental cleanup threshold. Preserve
receipts separately when retiring a worker.

Run `python3 -EsB native/prove.py` for two widths, a negative control and
recovery. On Linux, prime the base scene before `controls.py`. `existing.py`
checks the split patch. `variants.py` checks axis changes and rollback.
`variants.py --route` prints an evidence directory; pass it to `mode_control.py`
and `boundary.py` as their first argument before evicting the runner.
`profile.py` measures the compose handoff.

## Linux GTK and Mac

Set `gtkFrame` to the qualified sealed PNG, and `gtkDependencies` to the
qualified JSON mapping proof-relative filenames to SHA-256. An older absolute
trace with a single prefix is accepted only after normalization and checksum
verification. `window.py` also checks the sealed package in
`proof/jobs/seal-linux-pkg-ad80162f`, `inputs/minute-loop/live_bundle`,
`inputs/seal-chat/proofs/ref-ad80162f`, Bun and QuickJS under `proof`.
Quick mode also needs the pinned Node and Babel parser. The host needs user
systemd, Xvfb, D-Bus, xdotool, strace, cc and X11 and PNG development files.

```sh
./lab native window --prove --rollback
./lab native --from-run "$RUN" window --quick --sessions --next "$NEXT" --rollback
```

The worker copies the host and modules privately. Each frame gets an isolated
process, profile and loopback fixture. Quick mode validates literal locations
with a nonce bundle and falls back to bundling on unsupported substitutions.
Changes to the host, ABI, assets or module graph need a new qualified build.
Use full mode for deliberate changes to the controls used for readiness.
`window_preview.py` exercises compose, `proof_fast.py` compares quick and full
outputs, `binding_controls.py` checks ambiguous literals, and
`./native/lab window-controls` checks isolation and errors after priming quick
mode. GTK receipts grant no behavioral coverage.

On a Mac use `./lab native --from-run "$RUN_ID" window --quick --out "$PNG"`
with a shared ID. Integration routes to the worker and saves the verified PNG.
`./native/lab save --out "$PNG"` also accepts an inline image receipt on stdin.
It checks the PNG signature and digest and refuses overwrite. The Mac is the
client for this flow; the GTK pixels come from Linux.

## Compiler experiments

`./native/lab bench --llvm-only` runs private incremental Cargo builds.
`./native/lab bench` compares LLVM and Forge, and `--incremental` enables
incremental LLVM in that comparison. Supply Forge v0.2.1 under
`proof/tools/forge-v0.2.1` with `bin/forge`, `backend/librustc_codegen_forge.so`
and `manifest.json`. `./native/lab dynamic --direct rlib bin cdylib` compares
link modes. The single executable remains the normal edit path.

`./native/lab transfer initial "$BENCH_DIR"` uses the benchmark's qualified
lock. `./native/lab transfer move` tests a relocated checkout. For an optional
cross-worker replay copy only the trusted `transfer-work` and `transfer-results`
directories, excluding `target`, over private SSH into a fresh
`nativeState/forge-import` on the receiver. Verify the transfer independently.
Use the original producer's `bb.nativeState` and `bb.proof` in the receiver's
map. Run `bash native/vm_replay.sh import` and then `bash native/vm_replay.sh clean`.
The network-disabled bubblewrap namespace recreates producer paths; `clean`
discards imported caches and rebuilds within that disposable copy. The
experiment needs identical toolchain and backend digests. A measured transfer
plus import took 422.488 seconds versus 61.208 seconds for a local cold build.
There is no automatic transfer.
