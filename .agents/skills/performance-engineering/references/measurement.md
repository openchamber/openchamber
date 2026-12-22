# Measurement validity and attribution

## 0. Trust The Measurement Before Trusting The Number

**Prove the environment is not throttled.** Chrome stops producing frames and
throttles timers for windows it considers backgrounded or occluded, headless or
not. A capture taken that way reports near-zero rendering work no matter what
the page does. Disable background/occlusion throttling at launch and measure
frame liveness inside the capture. The same applies to any environment that
idles when unobserved.

**Prove zero is a measurement.** A metric reading zero, absent, or perfectly
quiet is a claim that requires evidence, because a disabled instrument reports
exactly the same thing. `RunTask` only appears under the disabled-by-default
timeline category; a scenario opened for the wrong directory renders nothing at
all. Before believing a quiet result, confirm the instrument fired and the
workload actually ran: assert on an independent signal, such as DOM growth
alongside the application's own render counters. A positive control proves it
outright: inject the effect the metric should catch (a 60 px shift through
`profile:switch --inject-script`) and confirm the metric reads it.

**Prove the probe ends where the user's wait ends.** A probe that fires on an
earlier moment reports a wait nobody has: "mounted" that fires when the HTML
splash parses, "content" that fires while the transcript is still invisible
behind a reveal hold. Check each end condition once against a screenshot or a
frame trace of the moment the user can act.

**Prove the workload is comparable.** When the stimulus varies in size between
runs, per-second and total figures are not comparable. Normalise by units of
work delivered, and check run-to-run spread on an unchanged build before
attributing any difference to a change. Run the before and after back to back,
interleaved when the delta is small.

**Prove the claim on the hardware it is about.** Headless Chrome composites on
a software GPU. Confirm
GPU and compositor claims with headed, uninstrumented runs
(`scripts/perf/DOCUMENTATION.md`, "Process CPU is the figure a user reports").

Keep probe and workload checks with the evidence. Flag any gap that limits the claim.

## 1. Reproduce And Measure

Capture the interaction at reported scale, on the unchanged build too when you will compare versions. Separate scripting, rendering, painting, network, disk and waits; compare total and self time. Count selector calls, scans, sorts, normalizations, allocations or notifications when timings are noisy.

**Separate timing from attribution.** Measure absolute numbers on the minified
production build and attribute on a diagnostic build of the same tree with
readable names and source maps. For React attribution, count renders per component from a React
commit hook injected before app code, and record whether each render changed
the DOM: zero mutations suggest work to investigate. Then
ablate: switch one suspect off in the page and re-measure (the tooling for
each step is under "Attribution" in `scripts/perf/DOCUMENTATION.md`). An unchanged
number can mean a small effect, a noisy probe or another bottleneck. Rank the
findings by measured share of the budget. Speeding up an intentional behavior
preserves the product decision. Removing it needs a new decision.

Treat every proposed optimization as a hypothesis. Memoization, caches, indexes, workers, and scheduling must address an observed cost or failure in the measured path. Keep the smallest mechanism that meets the contract (`openchamber-change-discipline`, *Structural Discipline*).

When comparing versions, use identical scenarios and build settings. Rerun the unchanged build if the baseline is missing or mismatched; a nearby scenario may never execute the changed path.

**A sampling profiler cannot explain native work.** Self time attributed to
`(program)` says only that the time was not in interpreted JavaScript. Use the
timeline trace, which names parsing, style recalculation, layout, layerization,
paint, and raster, and reserve the sampler for attributing application code.

**Reproduction may require production scale you do not have.** A threshold
effect is invisible below its threshold, and a development workspace is usually
below it. When a report will not reproduce, compare the reporter's scale
against yours on the specific dimension the code keys on before concluding the
bug is absent. When synthetic sessions miss the case, a private local session copy in an isolated stand can reproduce it. Keep its contents private (`scripts/perf/DOCUMENTATION.md`, *A Real
Session In The Stand*).

Profiling identifies where time is spent; it does not prove behavioral equivalence. Separately verify the applicable state, identity, layout, and lifecycle transitions for every structural optimization.
