# Strict macOS transcript benchmark

The [accepted baseline](evidence/report.md) used `d1726db391` on an M5. The [raw results](evidence/results.json), [summary](evidence/summary.json), and [recording manifest](evidence/recording-meta.json) preserve what was measured. The gate branch starts at `caa473acf2`; pass the desired revision explicitly when creating the disposable build checkout.

## Repeat a short batch

From the checkout containing this directory, prepare an isolated build and scratch space. Use Node 24, Bun, the project's pinned NSH toolchain, OpenCode 2.4.5, and Xcode command-line tools. All ports 54981 through 54987 must be available. The fixture provider runs on loopback and needs no account or model credentials.

```sh
export BENCH_ROOT="$(mktemp -d "${TMPDIR%/}/nsh-strict.XXXXXX")"
export BENCH_REPO="$BENCH_ROOT/build"
export BENCH_OPENCODE_BIN="$(command -v opencode)"
harness="$PWD/packages/nsh/bench/transcript-strict/harness"
git worktree add --detach "$BENCH_REPO" d1726db391
```

Run each command below inside a claimed heavy-run slot. The build script applies the probes only to the disposable checkout. Leave the app's normal startup and live transcript in place.

```sh
sh "$harness/build.sh"
bun "$harness/record-wire.ts" --out "$BENCH_ROOT/recording"
BENCH_FIRST_PAIR=1 BENCH_PAIRS=1 caffeinate -di node "$harness/series.mjs" series
```

The recorder runs the same 102-turn fixture recipe and records the full wire history and one reply. Event IDs and arrival timestamps are new; both clients in every batch replay one common recording. Reuse `$BENCH_ROOT/recording` across batches. The original baseline database was scratch data; the accepted report and per-round evidence are preserved here.

Run at most two pairs in one foreground batch. Advance `BENCH_FIRST_PAIR` across batches to alternate launch order. The runner checks `HIDIdleTime` before every foreground launch and stops its own app on physical input. If it stops for input or loses foreground, keep the rejected record and wait for a new idle window. Keep rejected pairs separate from the five valid pairs. The result directory holds `results.json` and per-round foreground and CPU samples. `python3 "$harness/summarize.py" <result-directory>` prints medians, ranges, and exact rejection reasons. The runner stops only the app, sampler and stand it starts. After all batches, remove the detached build worktree and scratch profiles; copy the measurement results somewhere durable first.

For CPU, use NSH application and Electron renderer, with the other Electron processes and WindowServer reported separately. Do not include profiler runs in the paired totals. The distance gate uses actual scroll events, and both views must receive the whole recorded reply.
