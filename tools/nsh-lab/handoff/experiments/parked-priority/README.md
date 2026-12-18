# Parked update priority experiment

Run on a dedicated private BB lab with a distinct machine configuration and an
approved window. Do not apply these patches to the installed lab. Both arms use
the same catalog readiness pool of 12 and the same runtime and runner. The
baseline takes no priority; the treatment lets the first parked edit at the
measurement barrier reserve the warm shell and holds followers until that
edit's verified shot, failure or 12-second deadline.

`runtime.patch` is the complete experimental delta from the deployed
`3c04b33582c5f33bb2c6d6f28a42495432158570991ee3d55d093b3ce3f2fd4e`
source snapshot. Use that snapshot's verified manifest and a zero-fuzz dry
run before applying it. Do not use the current repository runtime as a
substitute when reproducing the measured pair. `runner.patch` adds the barrier
publication to the repository runner; the same hunk also applies to the
historical BB runner. Preserve the exact runner used with each dataset.

1. With no host or socket, run `bash ./select-arm.sh "$LAB_ROOT" warm-first-12`
   from `tools/nsh-lab/handoff/experiments/parked-priority/`, with `LAB_ROOT`
   set to the absolute private lab path. The selector refuses to overwrite a
   previous trace.
2. Run `node check-election.mjs LAB_ROOT/live/trial.mjs`. Then run one two-author
   parked smoke with the bound-status runner, `NSH_LAB_TRIAL_BARRIER=1`,
   `--smoke --residency parked --early-status bound`, and the full experimental
   fingerprint. Use `MemoryHigh=2G`, `MemoryMax=3G`, `MemorySwapMax=0`,
   `CPUQuota=1200%`, `TasksMax=384` and the existing 16 GiB free-disk guard.
3. Preserve the smoke traces after cleanup and stop the host. Analyze with
   `python3 -B phases.py EVIDENCE --identity FULL_SHA --smoke`. A missing
   activation, warm shell, priority or follower wait invalidates the control.
4. Repeat **once per arm** with the same label corpus and runner, fresh evidence
   roots, and the successful smoke proof. Use `baseline` first. Recheck disk
   headroom and quiet I/O before each wave. Stop after cleanup on any failure.

Save `trial.jsonl` and `catalog-readiness.jsonl` alongside the runner's
`barrier.jsonl` before selecting another arm. Preserve the full run directories
including `result.json`, `residency.jsonl`, `resources.jsonl`, PNG verification,
and stop-host/cleanup receipts. For full waves omit `--smoke` when invoking the
analyzer. Archive manifests, exact source and runner files with their
checksums separately from the repository; do not commit evidence or credentials.
