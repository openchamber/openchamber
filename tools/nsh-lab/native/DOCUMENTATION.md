# Native source and recovery map

`lab` is the Linux dispatcher and the Mac inline-frame receiver. The shared
dispatcher owns SSH and run IDs. `paths.py` resolves machine settings through
`integration/machine.py`; never store operator paths in fixtures. The
installation can be read-only. See [README](README.md) for commands and
[Windows](windows/README.md) for the packaging and interaction requirements.

## What was recovered

- The Mac lab and build worker had the same 36 top-level native files. The
  benchmark source is now `benchmark.rs`. `lab window-controls` replaces the
  duplicate `controls.sh`. The window instructions are in the README.
  `variants.py`, `existing.py`, `window_preview.py` and `binding_controls.py`
  regenerate edits; old run directories are unnecessary.
- `native.py` binds the candidate, runner recipe and scope. `ready.py` links
  the sealed build. `engine.py` and `replay.py` prepare changed Core inputs.
  `graph.py` hashes sorted JSON of files, direct bindings and linker after
  replacing configured path prefixes with logical roots. System library paths
  remain exact. The reviewed sets contain 1,485 Linux files and 2,104 Windows
  files. The 1,196 GTK dependency hashes have a separate pin. Requalify a
  changed kit with independent evidence before changing any digest.
- `window.py` performs full bundle and bytecode generation. `hot_window.py`
  owns the quick cache, `literals.cjs` identifies candidate edits,
  `module.c` compiles bytecode, `grab.c` captures pixels and `gtk_frame.py`
  runs the synthetic fixture. `pixels.py` inspects captures offline.
- `bench.py`, `dynamic_probe.py`, `transfer_probe.py` and `vm_replay.*`
  preserve the compiler experiments. The private kit and stores are external.
- The Windows copy of `native.py` predates the shared Linux compiler changes.
  Both systems use the common copy. `guard.ps1`, `build.cmd`, `build.ps1`
  and `verify-windows.mjs` replace revision-specific launch, resume, sidecar
  and packaging wrappers. `stage-caches.ps1` consolidates both staging scripts
  and the warm-cache copy. `swarm.ps1` with `WindowJob.cs`, `prepare-stand.mjs`
  and `tools/` replaces the portable browser-pair variants. `probe.ps1`,
  `fixture.mjs` and `uia-target.ps1` cover desktop interaction. Old operator
  scripts for disk moves, process inspection, job switching and pruning
  have no automated replacement.

## VM recipes

Run these Linux recipes only in a reserved build environment with external
resource limits. Both lock `nativeState` and require a fresh output name.
The external inputs must be trusted, complete and prepared offline.

`bash native/recipes/jsx-cli/build.sh compiler` compares the pristine CLI
with the static-child patch. The optional `combined` mode uses the alternate
compiler patch with its runtime changes. The recovered manifests, toolchain
settings, Cargo lock and CLI build-script digest check an unpacked NSH 0.9.0
tree in `proof/inputs/ready-jsx-cli-24aaed6/src`; provide a sibling `cargo`
cache. `forward-prop-smoke/App.tsx` is the authored fixture. The generated
TypeScript config is omitted. This adjacent CLI recipe has not been proven
to reproduce the separate `live_bundle` executable.

`bash native/recipes/platform/build.sh KIND` retains the final combined
VM recipe. Under `proof/inputs/platform-native` provide `cargo`, `bin/llvm-ar`,
`dependencies/{nsh-0.9.0,ghostty,opencode-rune-patched}` and the qualified
`minute-loop/greens` directories. Each needs `COMPLETE`, `delta.patch`, the
patched `src` and `site/OpenChamber NSH Test/index.html`.

| KIND | Qualified green |
| --- | --- |
| `diff`, `balance`, `retirement`, `allocation` | `3c8a3221` |
| `scrollbar`, `table` | `c013-e900687e` |
| `icons` | `c021-ef1c21f3` |

The script checks patch applicability, runs the NSH check and web package
steps, and emits a file manifest and stage receipt. Its output is a web
candidate, not a desktop package. Older subsets, the alternate table patch
for another base and live proxy/stand launchers are outside this recipe.
Browser verification belongs to the live and replay adapters. Product trees,
binary kits, archives, sessions and generated evidence stay on the workers.
