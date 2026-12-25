# Changed-files gate

## Ownership

`check-changed.mjs` runs the pre-commit checks and compares lint findings and file sizes with the branch base. Package scripts own the individual checks.

## Invariants

- Dead-code analysis sees tracked files in their current state and untracked files that Git does not ignore. Deleted files stay absent.
- Knip's gitignore rules must not match ancestors outside the checkout.
- The analysis snapshot retains root and workspace dependencies through links. Cleanup removes only the snapshot, including after a failed check.
- Locale key parity checks the complete runtime dictionaries, including settings and feature spreads, in every gate mode. Type-checking verifies that call sites use keys from the English dictionary.
- Local runs on macOS and Linux keep one successful server compiler state and one clean-file list per UI or server lint batch in `node_modules/.cache/oc-gate`. The gate, `type-check` and `lint` share them. Removing the directory gives a cold run, and removing a worktree removes its records. CI and Windows use the ordinary commands.
- The server boundary, declaration pairs, workspace project references, Electron syntax, changed-file ratchet and size checks run every time. Only the server `tsc` invocation reads build info. It always reloads the project and decides which consumers need checking. Bun checks the complete workspace graph because its `check` command does not write reusable build info.
- Only file-local oxlint rules may use clean-file lists. Before adding a rule that reads other sources or external configuration, include those inputs in the key or disable reuse for that config. Oxlint selects files every time, including after ignore changes. A warning keeps the file in the next lint run.

## Decisions

### Why the steps run together

Locale keys, types, lint and the ratchet spend much of their time on one core each, so the gate starts them at once. Their output is held and printed in a fixed order. Lint warnings never fail the gate, and the UI has over a hundred old ones: a passing gate lists those in changed files and counts the rest.

### Local macOS scheduling

`bun run check:changed -- --fast` enters a per-user queue across checkouts. The queue uses Darwin's user temporary directory even when a stand overrides `TMPDIR`. It serializes checks because the next checkout's peak memory use is unknown. It checks memory pressure and competing processes before launch, reports the blocker and retries automatically. It neither samples CPU or swap nor interrupts a running check for resource use.

Registered or detected profiling and critical memory pressure hold a check for as long as they last, because it would spoil the measurement or the machine has no room. Everything else delays it for 45 seconds at most, and then it starts at low priority. Without that limit, sessions running builds and tests back to back, or swap keeping the pressure level up, left checks waiting until their callers timed out after 10 minutes.

`lib/fast-queue.mjs` admits matching requests from the same checkout, command, Node runtime and environment until it closes the socket and starts a fresh worker. The worker reads the current base, working files, configuration and dependencies once admission closes. Callers receive its output and exit status. A later request runs again, even if Git reports no changes. There is no saved check result. Cancelling one caller leaves the check running for the others. The worker inherits the lock so a coordinator crash cannot admit a second check while that worker runs.

`lib/mac-check-coordination.mjs` uses `lockf` on open descriptors. `acquireMacHeavyJob(kind, log)` registers `verify`, `react-lab` or `profile` before heavy work. Call the returned release function after cleanup in `finally`. These registrations are compatible with each other; the stand slot limit still applies. A waiting fast check releases the gate between attempts so nested stand commands can register. Process inspection also detects recognized builds, captures and older stands already running. Commands without registration can still start after inspection, so arrange a quiet window for sensitive measurements.

### Why each compiler run has its own build info

Concurrent gates can start from the same successful result. Each uses a private copy, with the same relative paths, then atomically publishes a checksummed record on success. A failed compiler leaves the previous record intact. An unreadable record causes a cold check, and an incremental invocation that fails without ordinary type errors falls back to the ordinary command. The gate never writes to build output directories.

### Why the UI lint script runs separately

Bun's workspace filter runs every other package's lint script. `lib/gate-lint.mjs` can pass just the changed files and previous warnings to the UI linter when its package script matches the supported command. Server lint uses the same mechanism after its own file discovery and batching. The key includes tool and plugin identities, the config, manifests and lockfile. Local file identities include the path, device, inode, byte length and nanosecond change time, so restoring a file's modification time cannot hide an edit.

### Why lint scripts resolve Bun before spawning it

An npm install can put only `bun.cmd` and `bunx.cmd` on the Windows `PATH`. Node cannot spawn these shims directly. The gate, its server lint step, and `deslop` use the shared resolver and run oxlint with `bun x`.

### Why Knip runs in a temporary source snapshot

Knip 5.80.0 passes absolute package entry patterns to fast-glob with relative gitignore patterns. The repository's `*.local` rule then matches the `.local` ancestor of OpenCode worktrees and loses package source mappings. A root symlink also produces incorrect results because resolvers canonicalize paths back into the original checkout.

Checkouts without a dot-prefixed path segment run Knip in place. For hidden paths, the gate copies only the files listed by `git ls-files --cached --others --exclude-standard` into a system temporary directory and links root and package `node_modules` directories. The Git-staged copy excludes Git metadata and ignored outputs, including `tmp`, `dist`, browser profiles and `packages/web/build`. The gate additionally materializes a package's root runtime-entry output tree when that entry is itself an ignored build artifact (see the next decision); those files exist for Node resolution but stay ignored for analysis. Apart from that resolution-only materialization, the clean-tree and unused-export reports match an ordinary worktree without those outputs.

Runtime sockets and other special filesystem entries are skipped because Knip analyzes files and they cannot be copied. Copy-on-write is requested where available, but the snapshot also stays source-sized on filesystems without it. No ignore rules or findings change, and the original checkout stays in place. POSIX uses `/tmp` so a hidden `TMPDIR` cannot reintroduce the failure.

### Why the snapshot stages primary-entry build outputs

Knip loads workspace package manifests while loading config files such as `packages/web/vite.config.ts`. That config-load resolution follows `main`/`exports` to the published entry (for example `@openchamber/account-core` → `dist/index.js`) rather than the `paths` map in `knip.json`, which only rewrites project analysis. A gitignored `dist`/`build` entry is absent from the Git-staged snapshot, so on Windows the junctioned `node_modules` link resolves the relative workspace package into the snapshot copy and Knip fails while loading the config.

When a declared root entry is missing from the staged snapshot but exists in the checkout, the gate copies that entry's output directory into the snapshot (for `dist/index.js`, the whole `dist` tree). Tracked source entries such as `packages/ui`'s `src/main.tsx` are already staged and are not re-copied; wildcard subpath exports and entries escaping the package directory are excluded. The copied root `.gitignore` and `knip.json` `ignore` still mark these build trees as ignored, so they satisfy module resolution without entering Knip's analysis or changing its findings.

# Container entrypoint and healthcheck

`docker-entrypoint.sh` clears the previous health target and passes its path
to the server, including when a command override runs it in the foreground.
After binding, the server records its actual address, port and per-start ID.
`docker-healthcheck.sh` reads the target and matches that ID against
`/api/system/info`, which works before UI login. Wildcard binds use the
matching loopback address. Another server can reuse both the port and the PID
in a separate namespace, so neither identifies the launch. The check does not
run CLI discovery, write instance state, or check OpenCode readiness.

A stop signal reaches only the container's first process, and the kernel kills
the rest when that process exits. The entrypoint therefore stays first, passes
the signal to the server as SIGTERM and exits with 0 once the server is gone.
It reads the server's PID when the signal arrives, because `openchamber restart`
inside the container starts a new one. `openchamber stop` was rejected for this:
with a UI password its shutdown request is refused, and it then kills the server
after 2.5 seconds. Running the server in the foreground was rejected too: a
server that exits alone, or an `openchamber restart`, would end the container.

The CLI log follower can keep the container running after the server exits.
Compose inherits the image's healthcheck and reports `unhealthy` once the
probe fails enough times. `restart: unless-stopped` acts on container exits.
Compose does not restart a running container solely because it is unhealthy.

# Remote web deployment

`bun run oc-dev remote-deploy-web --remote-id <id>` builds committed
`bohdan/dev` in a detached worktree. `--ref` selects another commit. Repeat
`--remote-id` to use one build on several Linux hosts. Configure each SSH host
and its health port in `oc-dev.json`; `service` and `serviceScope` override
automatic discovery of the user or system `openchamber.service`. Set
`packageManager` to `bun` or `npm` when the service needs a different global
installation than the command on the SSH user's PATH.

The installer replaces the existing Bun or npm global package. The same
archive carries the SDK from the source checkout and the portable bundled
OpenCode server. The host package manager selects native dependencies for
its CPU. The service owns bind address, authentication and environment.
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
