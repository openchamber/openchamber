# Transfer an accepted edit

Run commands from the installed lab root. The `work` client, adapter, shared store and SSH session manager live in `integration/`. The `handoff` commands read the private accepted revision, write shared changes and export confirmed candidates. They never install a candidate into a checkout.

Use the same OpenCode session or the same `--dir` as `work start`. Copy `delta` from the last successful update or plain `work close`. A rejected edit leaves the previous accepted revision available. Transfer before cleaning private work.

```sh
export NSH_LAB_WORKSPACE="$workspace"
revision=$(./lab work --dir "$work_dir" transfer "$accepted_delta") &&
  ./lab shared preview "$revision"
```

Omit `--dir "$work_dir"` for a session-owned edit. A transfer checks the owner, accepted revision, author head and sealed base under lock. It ignores unsent drafts. The destination author keeps unrelated paths. A conflicting edit to the same path stops the transfer. Retrying the same accepted revision returns the same `author@delta` while the destination head is unchanged. Keep the preview until the integrator has finished with it.

## Receive a confirmed candidate

Use the run ID and full candidate SHA-256 from the current passing shared assessment. Every changed path needs coverage. The exporter rechecks the completed receipt and stored candidate under the shared store lock. A replaced confirmation, changed candidate or incomplete assessment blocks export.

```sh
parent=$(mktemp -d "${TMPDIR:-/tmp}/nsh-handoff.XXXXXX")
./lab shared handoff "$run" "$candidate" --parent "$parent"
```

The private parent must be outside any checkout. The result identifies a new directory with read-only `source/`, `delta.json` and `delta.sha256`. A failed reconstruction removes the incomplete copy. The original base stays intact.

On BB the command reads `local.base` from the external machine map. On a client it uses the configured BB alias and root. BB must have the pinned `integration/base-e48fb08b.tar.gz` in the installation for automatic base delivery. The archive is an external input. Its verified Python extraction preserves `._index.tsx`, which macOS `tar` can discard as AppleDouble metadata. Use `--base "$base_copy"` to reuse a separate intact tree outside a checkout. Both paths verify the full tree digest.

The client allows 90 seconds without data and one hour total to receive the base archive. Both limits start when the receiver launches the transfer command and apply until it finishes, including the wait for the sender to exit. Preparing the SSH command and any shared connection beforehand, verifying the downloaded SHA-256 and unpacking the archive afterward fall outside these limits. A timeout reports the received byte count and elapsed time. The client removes partial downloads. Retry with a fresh private parent, or supply a verified local tree with `--base`.

For a separate transfer, use a private output directory and a trusted channel for the package hash:

```sh
umask 077
python3 handoff/handoff.py export --store "$store" --run "$run" \
  --candidate "$candidate" >delta.json 2>delta.sha256
```

Only use the files if export succeeds. Obtain `trusted_sha256` directly from the exporter over an authenticated channel. A digest accompanying an untrusted package cannot establish confirmation.

```sh
python3 handoff/handoff.py verify delta.json --sha256 "$trusted_sha256" --base "$base_copy"
python3 handoff/handoff.py unpack delta.json --sha256 "$trusted_sha256" \
  --base "$base_copy" --parent "$parent"
```

The 48 MiB package limit includes distinct changed blobs, file modes, relative link targets, deletions, before and after entries, coverage and identifiers. Verification checks each blob, reconstructs the manifest and rejects escaping links, cycles and ambiguous Mac paths. Review changed content before sharing the package.

## Offline checks

Use Python 3 with assertions enabled. Keep `NSH_LAB_CONFIG` outside the lab. The default is `~/.config/nsh-lab/machine.json`. These checks need no remote connection. The lease test uses Node and a temporary Unix socket. The frame test uses the existing `integration/frame_delta.py` codec.

```sh
for test in handoff/check-*.py; do python3 -B "$test" || exit 1; done
python3 -B handoff/prove-transfer.py
scratch=$(mktemp -d "${TMPDIR:-/tmp}/nsh-check.XXXXXX")
python3 -B handoff/prove-bb.py "$scratch"
```

`prove-bb.py` builds a small synthetic store, promotes a four-path change and checks export, verification and unpack. It leaves the result in the empty scratch directory you supplied. `prove-transfer.py` checks conflicts, repeat delivery, deletion, prior work and the last confirmed pointer. Its `--sealed` mode requires the installed BB base and creates disposable stores. `prove-local-bb.py WORKSPACE RUN CANDIDATE PACKAGE_SHA256` requires an approved live window and an existing confirmed assessment. It blocks self-SSH and removes its temporary work.

## Bound runner

`work-load-50.py` uses the ordinary work CLI. `work-load-50-bb.py` runs the same workload locally on Linux with an authenticated status probe. Both use the canonical work implementation in `integration/`. The probe checks the original lease, peer identity, source and expected revision before reading the status. Four worker threads share the observation window from 8 to 10 seconds after each update exits. A missed window or a refused probe counts as unavailable evidence.

Use a separate installed lab with an empty host. Set the local role to `bb`, match its absolute `root` to this installation and set `bb.workReference` to a direct absolute directory containing `visible-labels.json` and `frames/`. The reference must contain at least 50 independently labelled images of one size. On macOS `swift handoff/verify-work-50.swift "$completed_run"` checks 100 marked frames with Vision and writes the label list. Keep all images, labels and runtime manifests outside the repository.

With an approved window, check the reviewed engine identity first. Even this check decodes the reference images, so run it inside the dedicated scope:

```sh
systemd-run --user --scope --unit="nsh-work50-bb-$$" \
  -p MemoryHigh=2G -p MemoryMax=3G -p MemorySwapMax=0 -p CPUQuota=1200% -p TasksMax=384 \
  python3 -B handoff/work-load-50-bb.py --lab-root "$lab_root" --expected-engine "$engine_sha256"
```

The full workload requires a passing two-author smoke on the same engine. Use a fresh `work-50-bb-<unique-token>` directory directly under the installed `handoff/` for each run. Use a dedicated `nsh-work50-bb-` user scope with `MemoryHigh=2G`, `MemoryMax=3G`, `MemorySwapMax=0`, `CPUQuota=1200%` and `TasksMax=384`. Add `--approved-window --smoke --residency parked --early-status bound "$output"` for the smoke. Check cleanup and stop the private host before the next run. For the full run use `--approved-window --parked-smoke-proof "$smoke" --residency "$mode" --early-status bound "$output"`. Modes are `active`, `frozen`, `parked` and `mixed`.

Keep `barrier.jsonl`, `engine.jsonl`, `result.json`, `frames.jsonl` and `verified-pixels.json` together. `python3 -B handoff/work-load-50.py --recover-barrier "$output"` reads a partial run without starting clients. Successful timings require matching labels, frame hashes and successful CLI exits.
