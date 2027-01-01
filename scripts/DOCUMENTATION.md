# Changed-files gate

## Ownership

`check-changed.mjs` runs the pre-commit checks and compares lint findings and file sizes with the branch base. Package scripts own the individual checks.

## Invariants

- Dead-code analysis sees tracked files in their current state and untracked files that Git does not ignore. Deleted files stay absent.
- Knip's gitignore rules must not match ancestors outside the checkout.
- The analysis snapshot retains root and workspace dependencies through links. Cleanup removes only the snapshot, including after a failed check.
- Locale key parity checks the complete runtime dictionaries, including settings and feature spreads, in every gate mode. Type-checking verifies that call sites use keys from the English dictionary.
- Local macOS `--fast` runs keep one successful server compiler state and one clean-file list per UI or server lint batch in a private temporary directory keyed by the checkout's real path. Removing the directory gives a cold run. CI, other platforms, `--ratchet-only` and the full gate use the ordinary commands.
- The server boundary, declaration pairs, workspace project references, Electron syntax, changed-file ratchet and size checks run every time. Only the server `tsc` invocation reads build info. It always reloads the project and decides which consumers need checking. Bun checks the complete workspace graph because its `check` command does not write reusable build info.
- Only file-local oxlint rules may use clean-file lists. Before adding a rule that reads other sources or external configuration, include those inputs in the key or disable reuse for that config. Oxlint selects files every time, including after ignore changes. A warning keeps the file in the next lint run.

## Decisions

### Local macOS scheduling

`bun run check:changed -- --fast` enters a per-user queue across checkouts. The queue uses Darwin's user temporary directory even when a stand overrides `TMPDIR`. It serializes checks because the next checkout's peak memory use is unknown. It checks memory pressure and competing processes before launch, reports the blocker and retries automatically. It neither samples CPU or swap nor interrupts a running check for resource use.

`lib/fast-queue.mjs` admits matching requests from the same checkout, command, Node runtime and environment until it closes the socket and starts a fresh worker. The worker reads the current base, working files, configuration and dependencies once admission closes. Callers receive its output and exit status. A later request runs again, even if Git reports no changes. There is no saved check result. Cancelling one caller leaves the check running for the others. The worker inherits the lock so a coordinator crash cannot admit a second check while that worker runs.

`lib/mac-check-coordination.mjs` uses `lockf` on open descriptors. `acquireMacHeavyJob(kind, log, { signal })` registers `verify`, `react-lab` or `profile` before heavy work. Call the returned release function after cleanup in `finally`. These registrations are compatible with each other; the stand slot limit still applies. A waiting fast check releases the gate between attempts so nested stand commands can register. Process inspection also detects recognized builds, captures and older stands already running. Commands without registration can still start after inspection, so arrange a quiet window for sensitive measurements.

### Why each compiler run has its own build info

Concurrent gates can start from the same successful result. Each uses a private copy, with the same relative paths, then atomically publishes a checksummed record on success. A failed compiler leaves the previous record intact. An unreadable record causes a cold check, and a failed incremental invocation falls back to the ordinary command for diagnostics. The gate never writes to build output directories.

### Why the UI lint script runs separately

Bun's workspace filter runs every other package's lint script. The gate can pass just the changed files and previous warnings to the UI linter when its package script matches the supported command. Server lint uses the same mechanism after its own file discovery and batching. The key includes tool and plugin identities, the config, manifests and lockfile. Local file identities include the path, device, inode, byte length and nanosecond change time, so restoring a file's modification time cannot hide an edit.

### Why lint scripts resolve Bun before spawning it

An npm install can put only `bun.cmd` and `bunx.cmd` on the Windows `PATH`. Node cannot spawn these shims directly. The gate, its server lint step, and `deslop` use the shared resolver and run oxlint with `bun x`.

### Why Knip runs in a temporary source snapshot

Knip 5.80.0 passes absolute package entry patterns to fast-glob with relative gitignore patterns. The repository's `*.local` rule then matches the `.local` ancestor of OpenCode worktrees and loses package source mappings. A root symlink also produces incorrect results because resolvers canonicalize paths back into the original checkout.

Checkouts without a dot-prefixed path segment run Knip in place. For hidden paths, the gate copies only the files listed by `git ls-files --cached --others --exclude-standard` into a system temporary directory and links root and package `node_modules` directories. The Git-staged copy excludes Git metadata and ignored outputs, including `tmp`, `dist`, browser profiles and `packages/web/build`. The gate additionally materializes a package's root runtime-entry output tree when that entry is itself an ignored build artifact (see the next decision); those files exist for Node resolution but stay ignored for analysis. Apart from that resolution-only materialization, the clean-tree and unused-export reports match an ordinary worktree without those outputs.

Runtime sockets and other special filesystem entries are skipped because Knip analyzes files and they cannot be copied. Copy-on-write is requested where available, but the snapshot also stays source-sized on filesystems without it. No ignore rules or findings change, and the original checkout stays in place. POSIX uses `/tmp` so a hidden `TMPDIR` cannot reintroduce the failure.

### Why the snapshot stages primary-entry build outputs

Knip loads workspace package manifests while loading config files such as `packages/web/vite.config.ts`. That config-load resolution follows `main`/`exports` to the published entry (for example `@openchamber/account-core` → `dist/index.js`) rather than the `paths` map in `knip.json`, which only rewrites project analysis. A gitignored `dist`/`build` entry is absent from the Git-staged snapshot, so on Windows the junctioned `node_modules` link resolves the relative workspace package into the snapshot copy and Knip fails while loading the config.

When a declared root entry is missing from the staged snapshot but exists in the checkout, the gate copies that entry's output directory into the snapshot (for `dist/index.js`, the whole `dist` tree). Tracked source entries such as `packages/ui`'s `src/main.tsx` are already staged and are not re-copied; wildcard subpath exports and entries escaping the package directory are excluded. The copied root `.gitignore` and `knip.json` `ignore` still mark these build trees as ignored, so they satisfy module resolution without entering Knip's analysis or changing its findings.

# Container healthcheck

The image starts the foreground server directly. Its healthcheck compares
the launch ID in `/tmp/openchamber-instance` with `/api/system/info` and asks
`/health` for OpenCode readiness. A replacement process can reuse a PID and port.
Compose restarts the container on exit, not on health status alone.

Run `bash scripts/docker-lifecycle.sh IMAGE [UPDATE_IMAGE]` with local
Linux images and Docker Compose 2.24.4 or newer. It disables networking
and port publishing, checks login and session persistence across recreation,
and rejects a stale launch ID. With two images it also rolls back to the
first image using the same profile.

`bash scripts/docker-migration.sh IMAGE` builds the reference Dockerfile
from a separate `legacy-reference` checkout pinned to `cc3aa12a9`. The
test starts the reference, opens the same profile with the release image,
then returns to the reference. Only this migration test needs the checkout.
For prebuilt local images, run
`bash scripts/docker-lifecycle.sh --legacy LEGACY_IMAGE IMAGE`.

# Remote web deployment

`bun run oc-dev remote-deploy-web --remote-id <id>` builds committed
`bohdan/dev` in a detached worktree. `--ref` selects another commit. Repeat
`--remote-id` to use one build on several Linux hosts. Configure each SSH host
and its health port in `oc-dev.json`; `service` and `serviceScope` override
automatic discovery of the user or system `openchamber.service`. Set
`packageManager` to `bun` or `npm` when the service needs a different global
installation than the command on the SSH user's PATH.

The installer replaces the existing Bun or npm global package. Each private
archive contains one native Linux component. The default build targets the
local CPU. For a different CPU or a mixed fleet, pass `--archive <directory>`
and `--ref <commit>`. On each Linux builder, use the same checked-out commit,
installed dependencies and matching direct build. From the repository root:

```sh
version=$(node -p 'require("./package.json").version')
node packages/server-blood/distribution/npm/pack.mjs "$version" /path/to/direct.tar.gz --local "$(git rev-parse HEAD)"
file="linux-$(node -p process.arch).tgz"
mv "openchamber-web-$version.tgz" "$file"
sha256sum "$file" | cut -d' ' -f1 > "$file.sha256"
```

Collect the archives and their digest files from trusted builders in one
directory. The SSH probe selects `linux-x64.tgz` or `linux-arm64.tgz` for
each host. The installer checks the transfer digest, revision, component,
native files and CLI version before running the global install. A single
`--archive <file>` still works for retries on matching hosts.
The service owns bind address, authentication and environment.
Without a service, the existing launcher must restart the app.

`--rollback <version|latest>` installs a registry release and restarts the
same service. It leaves application data and OpenCode configuration in place.
If a source deploy fails on any host, use its printed `--ref` and `--archive`
arguments to retry that host without rebuilding.

# Docker startup

The entrypoint maps the legacy `UI_PASSWORD` environment variable to
`OPENCHAMBER_UI_PASSWORD` when the canonical variable is unset or empty. It
passes no password argument. For `OPENCHAMBER_UI_PASSWORD_FILE`, only the
server opens the mounted file, so its contents never become an environment
variable.
