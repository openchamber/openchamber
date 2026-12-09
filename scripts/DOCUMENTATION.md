# Changed-files gate

## Ownership

`check-changed.mjs` runs the pre-commit checks and compares lint findings and file sizes with the branch base. Package scripts own the individual checks.

## Invariants

- Dead-code analysis sees tracked files in their current state and untracked files that Git does not ignore. Deleted files stay absent.
- Knip's gitignore rules must not match ancestors outside the checkout.
- The analysis snapshot retains root and workspace dependencies through links. Cleanup removes only the snapshot, including after a failed check.
- Locale key parity checks the complete runtime dictionaries, including settings and feature spreads, in every gate mode. Type-checking verifies that call sites use keys from the English dictionary.

## Decisions

### Why lint scripts resolve Bun before spawning it

An npm install can put only `bun.cmd` and `bunx.cmd` on the Windows `PATH`. Node cannot spawn these shims directly. The gate, its server lint step, and `deslop` use the shared resolver and run oxlint with `bun x`.

### Why Knip runs in a temporary source snapshot

Knip 5.80.0 passes absolute package entry patterns to fast-glob with relative gitignore patterns. The repository's `*.local` rule then matches the `.local` ancestor of OpenCode worktrees and loses package source mappings. A root symlink also produces incorrect results because resolvers canonicalize paths back into the original checkout.

Checkouts without a dot-prefixed path segment run Knip in place. For hidden paths, the gate copies only the files listed by `git ls-files --cached --others --exclude-standard` into a system temporary directory and links root and package `node_modules` directories. Git metadata and ignored outputs, including `tmp`, `dist`, browser profiles and `packages/web/build`, stay out of the snapshot. The clean-tree and unused-export reports match an ordinary worktree without those outputs.

Runtime sockets and other special filesystem entries are skipped because Knip analyzes files and they cannot be copied. Copy-on-write is requested where available, but the snapshot also stays source-sized on filesystems without it. No ignore rules or findings change, and the original checkout stays in place. POSIX uses `/tmp` so a hidden `TMPDIR` cannot reintroduce the failure.

# Container healthcheck

`docker-healthcheck.sh` is the image's `HEALTHCHECK`. The container's main
process is the CLI's log follower, so it stays `Up` after the server exits and
nothing else notices. The script asks `openchamber status --json` whether an
instance is reachable and answers `unhealthy` otherwise; `status` always exits 0,
so the `state` field decides. The image's healthcheck is inherited by
`docker-compose.yml`, which needs no `healthcheck` block of its own.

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
