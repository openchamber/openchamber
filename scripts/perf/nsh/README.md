# Isolated desktop replay

Run from the repository root on the Mac that holds the dataset. Use Node 24,
the workspace's existing Electron distribution and a local APFS volume.
Set `OPENCHAMBER_DESKTOP_BLOOD_ROOT` to the absolute path of an unpacked
macOS Blood package. The driver also accepts `OPENCHAMBER_HMR_BLOOD` if the
desktop variable is unset. Keep
the display awake, with the same monitor, scale,
refresh setting and power mode throughout. Pause other builds and measurements.

```sh
bun run profile:nsh --modes off,1x,60,120 --seconds 12 --repeats 2 --profile
```

`off` keeps the upstream connection and history without publishing events.
`1x` follows saved message and part times. Individual token arrival times were
not recorded, so deltas within a part are interpolated. A number selects
synthetic concurrent sessions, not a replay speed. The supported counts are
1, 10, 30, 60, 120 and 200. `--seed 1` fixes the synthetic generator.
`--burst` groups deltas. Use `--speed 0.5`, `1`, `2` or `4` for the base
rate, or `0.5x`, `2x` and `4x` to override it for a historical mode. Keep
accelerated and burst results separate from the original cadence.
Each pass reverses the
previous order. `--seconds` sets the scroll and typing durations. The replay
starts after the three chats are warm and continues through navigation. Compare
the event counts in each phase before comparing a busy interval with a quiet one.

`--scroll-input gesture` (default) sends a continuous CDP mouse gesture per
second, alternating 5,500 CSS pixels toward older messages and 4,500 toward
newer ones. Each stroke has its own hit test. `--scroll-input wheel` keeps the
discrete control: a separate wheel dispatch every 25 ms, skipping late slots.
Compare actual travel, direction changes and elapsed replay time. A command
count is neither a wheel event count nor evidence that the transcript moved.

`planned.peakSteps` counts overlapping steps with a five-minute cap per step.
The cap affects only that statistic. `maxActive` follows inferred execution
lifetimes through recorded completions, including steps that started before
the replay window. Neither value counts simultaneous model requests.

The driver builds the current web UI in a private directory, adds references
to the UI stores for observation and navigation, and packages a local copy of
Electron with the desktop preload. Its measurement entry point uses the
packaged `openchamber-ui://app` origin. It has no single-instance handoff,
native command handler, updater or debugging listener. Only this window's
`webContents.debugger` receives commands. The driver verifies `SHA256SUMS`
and runs `libexec/server` directly. Its only upstream is the authenticated
loopback replay in the driver. It never needs a Core executable. macOS
sandbox profiles constrain the two children before launch. Blood can execute
only its own image and write only to its temporary profile. Electron can
reach only Blood. The browser denies external navigation,
downloads, permissions, guest views and requests outside the local read paths.
Machine rows are offline fixtures. The harness does not measure production
main-process integrations such as tray, SSH, updater or background service control.

No database copy is needed. The driver reads the local source, creates a
sanitized settings and storage seed, and starts each mode with fresh app data.
The seed resolves desktop overrides before writing the profile fields and
their settings mirror. Blood requires a private `oc-profile-*` directory
beside the workspace under `/tmp/opencode`. The launch directory is the
mapped project of the NSH lead. The child index covers that directory and
any additional folders confirmed for the temporary profile. A project in
the settings seed alone does not grant access.
The source counts still include children in other projects and worktrees.
It prints aggregate JSON lines. Do not log raw CDP replies, settings, identifiers,
messages or capture screen contents. A capacity failure occurs before starting
the build unless `df -g` shows more than 40 GiB free, memory pressure reports
at least 35% free and the one-minute load is below 8. Check the same limits
before each mode and stop if swap has grown by more than 1 GiB.

## Reading a run

* Compare `expected` with `actual`. Configured sidebar projects and the
  database project catalog have different scopes. Check missing session IDs
  separately inside and outside the replay, archive counts, storage keys, tabs
  and panel matches. `sourceChanged` flags writes to the source during the run.
* `frames` reports requestAnimationFrame intervals in ms. `skipped` estimates
  missed intervals relative to the median cadence during calibration. Compare
  that cadence to `info.hz` and inspect focus loss. This is a renderer scheduling
  signal, not a hardware presentation counter.
* `input` runs from the composer input event timestamp to the next animation
  callback. A read-only foreground uses the lead composer (`typingOnLead`).
   `wheelDispatch` and `wheelToFrame` measure from each chat wheel event's
   timestamp to its listener and to the next animation callback respectively.
   Neither proves a paint or movement. `scrollGaps` measures intervals between
   chat scroll notifications on the same element, including pauses at turns.
   Compare `frames` with `timerGaps` (50 ms renderer timer) and long tasks.
   `ticksDuringLongestFrame` counts timer callbacks between the two animation
   callbacks with the largest timestamp gap. A timer that keeps firing during
   a gap rules out a JavaScript freeze spanning the entire gap.
   Each fresh profile measures the first scroll after chat warmup. A repeat
   over already rasterized rows can be much faster. If frames stop while
   timers run, inspect GPU raster flushes in a Chromium trace before blaming
   the input driver or React. The CPU sampler alone cannot see those stalls.
   On macOS the replay's write sandbox can reproduce cold GPU costs on every
   launch. Check `Display::DrawAndSwap` gaps separately from animation
   callbacks. A fresh Electron profile does not guarantee a cold GPU cache,
   and the first draw can stall even outside the sandbox. Compare synthetic
   rows across fresh processes and report the first pass separately. Never
   relax the replay sandbox for a run with local history.
   Older `scroll` samples paired a pending wheel with an arbitrary later
   scroll, even across a boundary where the wheel had no effect. Do not compare
   those samples to the new fields. Null means no sample. Switch times
  include the readiness probe interval. Typing uses text insertion, never Enter.
* `cpu` is the change in process CPU time divided by wall time, with one core
  at 100%. RSS is per process in MiB, not unique memory. The driver includes
  the simulator. `loopP99`, upstream schedule lag, backpressure, subscriber
  gaps, socket frames, load and focus help identify contaminated comparisons.
  The hidden window uses CDP focus emulation with background throttling disabled.
  Expect native `focused` to be false. Check `rendererFocused` and `focusLosses`;
  moving between controls does not count as losing window focus.
* Compare `--variants closed,opened` on fresh runs with the same seed and
  foreground. `nsh` and `nsh-background` use the same chat with targeted or
  background traffic. `other` is a different chat. `startup` includes new
  roots and execution starts. `steady` ends near 8.5 replay seconds and
  `wave` covers the first synthetic rollover through 12 seconds. Check
  `replayMs` and event types for spillover. Later actions can span rollovers.
  Historical traffic has no imposed ten-second boundary.
* Source builds count commits of ChatViewport, SessionSidebar and LeadResults
  via layout effects, not every descendant. Compare `sync` with upstream reads,
  layout counts and durations (seconds), and scrollTop travel (CSS pixels).
  `--packaged-ui` uses snapshot assets with the current server and omits
  source-only counters. `driverLoopP99` measures the simulator process.
* `--profile` samples the measured scroll and typing separately. Compare to an unprofiled
  pass for sampling overhead. `hot`
  contains renderer self samples mapped to file basenames and lines where
  possible. Attribute a cause only when it recurs across comparable passes.
  A profile of a different event window does not explain a single slow frame.
