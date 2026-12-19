# NSH live lab

Run from `$LAB` on BB. `live/isolate` starts `live/stand.sh` in private Linux network and PID namespaces. The only interface is loopback. Every stand gets new empty HOME, XDG and data directories and a project named **NSH Lab (synthetic)** with one generated README. The local fixture provider generates the two-question request. No imported project, session database, credentials or user settings. The app is the integrated web build with its pinned Wasm and the candidate's NSH source. This is an offline development harness.

`./lab live trial --scenario live/sidebar.json` runs a real hot source edit and then an ordinary build for pixel comparison. A scenario records a unique `replace` pair in a TSX `path`, actions (`expect`, `click`, `type`), before and after expectations with the same selector, and the property that must change. Coordinates and dimensions accept inclusive ranges in CSS pixels. The `sidebar.sh` executable shows how to use one with `preview --check sidebar=$PWD/live/sidebar.sh`. An uncovered path stays unchecked. Evidence includes source hashes, observed bounds, actual screenshots and candidate identity.

## Shared previews

Use a separate `preview --thin` run per author. Keep the foreground lease running:

```sh
./lab live --from-run "$RUN" serve --shared --scenario "$PWD/live/sidebar.json"
```

From another terminal in the same directory:

```sh
./lab live --from-run "$RUN" status
./lab live --from-run "$RUN" shot --version 1
./lab live --from-run "$RUN" edit --version 1 --revision 0 --request-id "$UUID" --file packages/nsh/src/ui/work-status-context-section.tsx --from "$EDITED_FILE"
./lab live --from-run "$RUN" request --request-id "$UUID"
./lab live --from-run "$RUN" dispose
```

`--lazy` defers rendering until first use. Omit `--scenario` for the form. A custom scenario supplies a TSX `path` and `actions` to reach the screen. `--file PATH` instruments additional TSX. The default publication includes the form, field control and sidebar. Additional modules require a new publication. Missing, removed and incompatible deltas fail explicitly; use dedicated full `serve` for other changes. A live edit that needs replacement returns `reload-required` unless the caller grants `--reload`. Click and type require the current generation and revision.

The first shared lease starts an independent systemd user service. One browser and one synthetic backend serve all leases. Each gets its own origin, browser context, fixture session, screenshots, socket and owner. The proxy limits API requests to fixture reads and filters other session IDs. It does not support arbitrary backend writes. The lab assumes trusted developers on the same Unix account; it is not a security boundary for hostile code. `host-status` reports totals, `stop-host` requires zero leases, and `host` is for foreground diagnostics. An incompatible host rejects new leases. The host exits after two idle minutes. `cleanup.json` records context IDs checked against CDP and removed fixture sessions.

Pages freeze after 15 idle seconds. Chrome stops timers and sends a blur during the transition. On return the lab checks the pending form, draft, focus and selection. At 60 seconds by default, or under memory pressure, the lab discards the renderer after checking its checkpoint. `--park-seconds 0` disables both transitions. Full restoration recreates the page and replays scenario actions. Only the fixture form draft, focus and selection are checkpointed, not arbitrary component state. A short selection guard during restoration yields to the first interaction, blur or value change.

## Interrupted edits

Generate a fresh UUID per logical edit. `--request-id` accepts compact and dashed forms; keep the spelling on retries. An identical repeat returns the stored result. Changing file, source bytes, base revision, version or reload flag under the same ID is rejected. `requests/<id>.json` under `adapters/live` is published atomically; `<id>.tsx` holds the submitted text. A committed result describes that owner and generation, not a later restart.

After a lost reply query `request`. `committed` and `rejected` are final. `unknown` is not a rejection: the request may be in transit. A `pending` request with a dead owner reports `interrupted`. If an owner stops responding, stop only its client unit and wait for lease cleanup. Keep the last acknowledged source and private draft. Start a fresh lease, restore the acknowledged text and retry the draft under a new UUID against the new revision. Never advance accepted source on an ambiguous outcome.

## Private proofs

From a clean source distribution, run the following on an approved Linux
worker. Use a new absolute output directory under a short private path.
Obtain the input digest separately as described in [installation](../DOCUMENTATION.md).
Allow space for a full copy of `proof/` and `base/` plus more than 15 GiB
free on disk and more than 12 GiB available RAM when the stand starts.

```sh
python3 -B live/checks/clean.py --inputs "$INPUTS" --sha256 "$TRUSTED_DIGEST" --output "$OUTPUT"
```

This installs into a fresh directory with spaces, an apostrophe and a percent
sign. The default trial changes “Context sources” to “Sources in use”,
checks the hot edit against an ordinary build and keeps receipts under
`$OUTPUT/runs`. The private installation is removed on exit. Choose a new
output directory for each additional `--case`: `browser-case` checks edit
entry state and retries, `native-input` checks ordinary typing, and `thaw`
checks selection changes and input replacement during recovery. Each runs
in a disposable copy with its own diagnostic entry point.

For browser-free checks with Node 24, run `node live/checks/check-catalog-readiness.mjs`
and `node live/checks/check-provider-readiness.mjs`. Run
`node "$LAB/live/checks/socket.mjs"` from a fresh short temporary directory
to keep its `socket.json` outside the distribution.

Run `python3 live/shared-proof.py 20 --thin --matrix` on a dedicated Linux worker. Its output directory holds the author store, timings, replay and conflict results, freeze and return checks, and cleanup evidence. Pass that directory to `python3 live/lease-proof.py DIRECTORY` to test marker and socket ownership. Use `NSH_PROOF_STORE=DIRECTORY/store` for `crash-proof.py` and `mixed-proof.py`. The crash proof terminates a driver in a disposable copy and checks the surviving peer.

For staging, set `NSH_PRIVATE_LAB` to a separate, complete installation with no live host. The mixed proof also needs `NSH_ORDINARY_FRAME`, the absolute path of `ordinary.png` from `./lab live trial --scenario live/sidebar.json`. The 50-author proof (`python3 live/fifty.py`) creates a separate `store` and `Version-*` previews there. `python3 live/wake.py COUNT` reuses those previews. For `view-proof.py` set `NSH_PROOF_STORE` to that 50-author store. Keep the work and private installations on the same sealed base.

## Recovery

After a failed thaw, use [the recovery procedure](../adapters.md#recover-a-live-draft-after-a-failed-thaw). Preserve the bound lease and original request ID. A new edit may start only after successful recovery. Check its `before` against the verified state at entry. A later interaction must survive the edit and any replay.
