# Windows worker

Use a dedicated Windows test account and a fresh PowerShell process per task.
The shared `windows` role needs `root`, `base`, `proof`, `nativeState`,
`rustup` (the directory containing `toolchains`), `msvc` (versioned MSVC
directory), `kits` (versioned SDK Lib directory), `gitBin` (Git Bash bin)
and `vsDevCmd` (the batch file). Put Python 3.11+ on PATH as `python.exe`
or `python3.exe`. The launcher skips WindowsApps aliases.
Run these commands from the lab root. Keep all inputs on private local drives.

## Sealed Core

`python -EsB native/native.py scene` and `python -EsB native/prove.py`
use the shared adapter and the saved `proof/runner-target/runner/build`
graph with fat LTO. Only the sealed Core is supported on Windows. Edited
Core patches run on Linux.

## Packaging

Use a dedicated writable `proof` workspace for a package build. Keep `base`
read-only and separate. Stage `source` as a fresh extracted copy of the
qualified tree, `inputs` with the tree archive, packager archive and offline
preload listed in `guard.ps1`, and `nsh-home/nsh-0.9.0/bin/nsh.exe`. Supply
the private Node and Bun under `nativeState/bin`. Check source before
installing dependencies: `verify_tree.py MANIFEST SOURCE` expects lines of
`mode blob sha1<TAB>path`; `verify_tree_sizes.py MANIFEST SOURCE` expects
`mode blob sha1 size<TAB>path`. The latter only compares sizes and link types.

Supply reviewed offline copies of `cargo/registry`, `bun-cache` and
`warm/opencode-server` in `nativeState/cache-seed`. Omit Git caches, local
configuration, credentials and links. `proof/inputs/cache.json` must contain
exactly those three keys. Each value maps every relative file path (forward
slashes) in that group to its lowercase SHA-256. Obtain `$pin`, the SHA-256 of
the manifest bytes, independently from the trusted supplier. Never derive the
trusted pin from the received seed. An interrupted copy can be retried with
the same pin. Already published groups must match in full.

```powershell
powershell.exe -NoProfile -File native\windows\stage-caches.ps1 -ManifestSha256 $pin
powershell.exe -NoProfile -File native\windows\guard.ps1 -ManifestSha256 $pin -Minutes 120
```

The guard checks hashes, headroom, slot ownership and deadline. `build.cmd`
selects the private kit; `build.ps1` builds the server payload and packages
or resumes a staged ZIP. `extract.py` requires a fresh `proof/portable`
directory name. Before retrying, preserve an existing extraction separately.
`verify-windows.mjs` checks the selected runner, test identity, chunks, ZIP
entries and every staged server file. Require successful guard exit and
`proof/out/package.verified.json`. Retain failed logs for diagnosis.
Resume requires the same workspace, matching archived source files and
the payload digest recorded in `proof/evidence/payload.json`. An incomplete
payload without this receipt requires a fresh workspace.

Run `python -EsB native/windows/controls.py PATH` with a private scratch
parent, preferably on a different drive from TEMP. It uses synthetic seeds,
checks both environment profiles, invokes the configured developer batch
file and stops at the deliberately invalid source archive before any build.
Use `--swarm-only` to exercise Prepare, Run and Clean with inert executables
in private scratch. These controls require free swarm ports. They stop at
the synthetic stand exit, before opening listeners or launching a browser.

## Interactive checks

During an authorized desktop window run `probe.ps1 -Tip NAME -Fixture
-Executable PATH` or substitute `-OwnServer`. Use a fresh name each time.
The executable must be a test package. The probe reserves a private profile,
checks loopback ownership, operates the actual window with UI Automation,
and cleans up its own processes and temporary protocol registration.
`uia-target.ps1` supplies a separate minimal UI Automation target.

For browser comparisons provide a private `nativeState/swarm` containing
`react` with built web assets, `bin` with Node, Bun, Git, OpenCode 2.5.0,
ripgrep and Chrome, `bun-cache` and `players/NAME/{site,runtime,nsh}`.
Run `swarm.ps1 -Action Prepare -GrantedWindow -Minutes N`, then `-Action Run`
with the same time controls and `-Player NAME -Capture LABEL -CaptureOnly`.
Use the actual remaining window for `N`. Without `-CaptureOnly` the job holds
the tabs until the deadline or `-Action Stop -GrantedWindow`. `-Action Clean
-GrantedWindow` removes scratch data under lock after listener checks.
Use separate processes because `WindowJob.cs` binds the current process
and its descendants to the job. The ports are local to this worker.
