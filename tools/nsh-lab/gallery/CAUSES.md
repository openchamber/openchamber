# Investigate visual differences

Run from the installed `gallery` directory. The Mac launcher forwards arguments to the gallery worker. Use paths on that worker under its configured lab root. Prepare the [gallery and search inputs](README.md) first. For `verify` and `prove`, export `GALLERY_BUILD` with the relative sweep folder containing the compiled selection. Use trusted synthetic inputs only.

```sh
./causes verify OVERLAY UNIT:STATE
./causes verify SOURCE --manifest MANIFEST --paths CHANGED UNIT:STATE
./causes report OBSERVATIONS.jsonl --json
./causes report PAIRS.jsonl --capture
./causes prove
```

`OVERLAY` contains only edited files at repository paths. For a snapshot, `MANIFEST` maps paths to `["f",sha256]`; `CHANGED` is the exact changed-path array. The optional `NSH_LAB_CANDIDATE` on the worker must match the manifest digest. Select 1–16 generated starting states. Both themes run. Only existing regular TS/TSX source files under `packages/{nsh,ui,sdk,account-core,web}/src` qualify. Edits to fixtures, declarations, generated files and tests, additions and deletions are unsupported.

The runner builds NSH with and without the selected edits. It matches watched compiler inputs to reachable imports, reverts up to six likely sources individually, then checks restoration with a clean rebuild. Inspect `candidate-input.json`, `plan.json`, `observations.jsonl` and `report.json` in the printed directory. Untested reachable inputs, unstable restoration or ambiguous regions limit attribution. A path in the import graph alone is a hypothesis. `prove` runs controls including bad inputs. No command updates a baseline or grants promotion coverage.

## Frame contract

One synthetic JSON object per line, `schema: 1`, `unit`, state `id`, `theme` (`light` or `dark`), `side` (`react` or `nsh`), physical `viewport: {width,height}`, `reference`, `candidate`, and `changes`. Each frame contains `build`, relative `png`, `sha256`, `errors: []` and `regions: [{id,parent,x,y,width,height,component?}]`. Use top-left pixel coordinates and repository-relative component paths. A root has `parent: null`. Exactly one region in each frame, including reversion and restoration frames, must have the row's ID.

Each change supplies `path`, unequal `before` and `after` SHA-256 digests and an optional `symbol`. Use `[]` for unknown changes. Optional `reverts` contains one image per tested path with that `path`; `restored` is the final clean rebuild frame. Exact RGBA is the default. `--capture` uses a maximum RGB channel difference above 12 for comparison; it does not run capture's semantic checks. Restoration always requires exact RGBA. Exit 2 indicates invalid input; inspect the harness errors even when some pairs are usable.
