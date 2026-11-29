# Changed-files gate

## Ownership

`check-changed.mjs` runs the pre-commit checks and compares lint findings and file sizes with the branch base. Package scripts own the individual checks.

## Invariants

- Dead-code analysis sees tracked files in their current state and untracked files that Git does not ignore. Deleted files stay absent.
- Knip's gitignore rules must not match ancestors outside the checkout.
- The analysis snapshot retains root and workspace dependencies through links. Cleanup removes only the snapshot, including after a failed check.

## Decisions

### Why lint scripts resolve Bun before spawning it

An npm install can put only `bun.cmd` and `bunx.cmd` on the Windows `PATH`. Node cannot spawn these shims directly. The gate, its server lint step, and `deslop` use the shared resolver and run oxlint with `bun x`.

### Why the version scripts share the Bun resolver

`auto-version.mjs` and `bump-version.mjs` both refresh the lockfile by spawning Bun. The resolver finds `bun.exe` when an install left only `bun.cmd` on the Windows `PATH`, which Node cannot spawn without a shell.

### Why the next version comes from the app's manifest

`auto-version.mjs` derives the next version from `packages/electron/package.json`, the manifest of the thing being built, rather than from the highest version among the release manifests. A checkout can carry a mixture: a fork that moved some manifests and not others. Taking the highest would jump the app's own line to whatever an untouched manifest still said, which is a different product line entirely.

### Why every release manifest moves together

The app checks the version of the server it connects to, the SDK and the server are published at the app's version, and the extension engine floor is derived from the running app's version. A set of manifests that disagree describes an app nobody built.

### Why the lockfile is refreshed after a version write

Bun packs a workspace dependency at the version in the lockfile, not the one in the manifest, so a manifest that moved without the lockfile publishes the old version. The refresh runs with `--lockfile-only --ignore-scripts` so it neither touches `node_modules` nor runs install hooks.

### Why Knip runs in a temporary source snapshot

Knip 5.80.0 passes absolute package entry patterns to fast-glob with relative gitignore patterns. The repository's `*.local` rule then matches the `.local` ancestor of OpenCode worktrees and loses package source mappings. A root symlink also produces incorrect results because resolvers canonicalize paths back into the original checkout.

Checkouts without a dot-prefixed path segment run Knip in place. For hidden paths, the gate copies only the files listed by `git ls-files --cached --others --exclude-standard` into a system temporary directory and links root and package `node_modules` directories. Git metadata and ignored outputs, including `tmp`, `dist`, browser profiles and `packages/web/build`, stay out of the snapshot. The clean-tree and unused-export reports match an ordinary worktree without those outputs.

Runtime sockets and other special filesystem entries are skipped because Knip analyzes files and they cannot be copied. Copy-on-write is requested where available, but the snapshot also stays source-sized on filesystems without it. No ignore rules or findings change, and the original checkout stays in place. POSIX uses `/tmp` so a hidden `TMPDIR` cannot reintroduce the failure.
