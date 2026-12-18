# Full app in React Lab

From the checkout with Node 24:

```sh
node tools/react-lab/lab.mjs app --view split --keep
```

This opens the checkout's web app in a private Chrome profile. A local fixture edits `src/api/retry.ts` in a scratch project. Choose `--view chat` for the answer and composer, `--view diff` for the expanded Git panel with a unified diff (default), or `--view split` for two columns. `--headed` shows the window.

`--keep` holds the page after `ready`. Attach a CDP client to the `cdp` WebSocket in that JSON line to use the exact tab. The `url` opens the session, but the expanded panel and pointer state belong to the tab. Stop the command with Ctrl-C or send SIGTERM to the printed `pid`. Closing the tab also ends the run. The default closes after the capture. On Linux the browser and its port are inside the stand's network namespace.

```sh
node tools/react-lab/lab.mjs app --measure --cold --out tmp/app-cold
node tools/react-lab/lab.mjs app --measure --out tmp/app-warm
```

Use a new output directory for each run. `--out` saves screenshots. `--measure` records two visits, each with a full reset, a fresh browser context and a new fixture session. For a unified diff it toggles to split and back. Timings are milliseconds. `navigate` ends at the load event, `chat` at visible answer text, `interactive` at a reachable composer with live frames. Babel active time is the union of overlapping transform calls inside Vite. It overlaps browser timings and can include async waits. CPU and peak RSS in these records belong to the Vite process. `visitMs` starts before reset; `ms` on `ready` and `closed` includes startup.

Local POSIX runs copy this checkout's private React Lab Babel snapshot into the stand's empty home before Vite starts. On macOS a new linked worktree can also inherit unchanged modules from the main checkout's React Lab snapshot. `--cold` skips both sources. The checkout's web plugin checks each entry against the current module, source, compiler settings and versions. After a successful capture and shutdown the lab refreshes only this checkout's snapshot. To clear it, stop runs and remove just the temporary directory printed after `Babel snapshot:`. CI always starts cold. The [snapshot limits and trust rules](../../../scripts/verify/DOCUMENTATION.md#why-a-private-copy-of-react-transforms) also apply here. Verify, React Lab and the user's development server have separate caches.

The lab uses the behavior runner's slot, network isolation, managed server, fixture, browser and process cleanup. It does not load a scenario or issue a verification verdict. Source reloads or console errors during preparation invalidate the capture.

On a local Mac outside CI, the app waits for any running `check:changed --fast` before starting its clock or preparing tools. Fast checks wait until the app finishes cleanup, including when you use `--keep`.
