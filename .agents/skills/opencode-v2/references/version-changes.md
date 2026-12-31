# OpenCode release comparison and pin updates

## "What's new in OpenCode 2.x?"

For a full release comparison, check API changes between the pinned and target tags. For a specific feature follow its consumers and upstream implementation.

1. In the reference checkout: `git fetch origin --tags`, pinned = the `@opencode/server` version in `packages/electron/package.json`,
   newest = `git tag -l 'v2.*' | sort -V | tail -1`, then
   `git diff --stat vPINNED..vNEWEST -- packages/schema/src packages/protocol/src packages/server/src packages/client packages/plugin/src`. Include other paths if they affect the integration.
2. Classify each change to a route, event, schema or plugin hook:
   **breaks us** (name the consuming OpenChamber file), **fixes a workaround**
   (name the one in the parent skill that can go and what the user gains), **closes an open
   ask**, or **neutral**.
3. Check every watched upstream issue and every patch in the parent skill (*Patches over OpenCode's bugs*) against the new tag.
4. Lead with user impact and open decisions. Include changed patch status, resolved issues and workarounds that can go. Keep neutral items with the comparison evidence.

## Bumping the pinned OpenCode

Move every pin to the same tag. Update the dedicated reference checkout to that tag (`git checkout vX.Y.Z` in `~/projects/opencode` on the maintainer's machine). This selects upstream source for comparison and leaves OpenChamber's patches in the bundle scripts. If switching would disturb other work, inspect the tag separately.

Run `node scripts/check-opencode-pins.mjs` and `bun install` in OpenChamber. Check the resolved versions in `bun.lock` and run the affected Blood, UI, desktop and VS Code tests. A new message type or event needs projection in `model.ts` and `events.ts` to render.

Blood and desktop share the server built from `packages/electron/opencode-server`.
`server.mjs` there copies the
option mapping of OpenCode's `packages/cli/src/server-process.ts`. Diff that
file between the tags (`git diff vOLD..vNEW -- packages/cli/src/server-process.ts packages/cli/src/node packages/cli/vite.node.config.ts`)
and carry over every change to the `default` and `stdio` modes: a new
environment variable, option or startup step, and a new native loader or
rewrite in the Node build. Check `scripts/opencode-session-plugins.mjs` under Electron
against the new core, including single-core resolution and the shared lead policy.
Run `bun run --cwd packages/electron prepare:opencode-server` and
`bun run --cwd packages/electron verify:opencode-server`, then one real turn through
the staged server (`packages/electron/opencode-server/DOCUMENTATION.md`).
For the stock Linux x64 CLI, update the executable SHA256 in `Dockerfile` and
`packages/electron/scripts/blood-resources.mjs` and the version in the adjacent
`DOCUMENTATION.md`. A bump also runs the check in
the parent skill’s *Patches over OpenCode's bugs*. Use the requested model or service, or a global test default when choosing one.

Two pieces of the staged server keep outbound requests on HTTP/1.1 and need
a check when `@opencode/core` moves:

- `packages/electron/package.json` pins the one `undici` the bundle carries, for
  OpenCode's imports too (`undiciPlugin`). It may be newer than the version
  `@opencode/core` pins and never older; bundling fails when it is. Keep the
  newer of the two. `opencode-server/http1-fetch.mjs`
  branches on the runtime's undici major (`process.versions.undici`), so a new
  major needs those branches checked too.
- `packages/electron/scripts/bundle-opencode-server.mjs` (`clientTlsHttp1Plugin`) patches
  `@opencode/core/dist/effect/client-tls/client-tls.node.js`, inserting
  `allowH2: false` after `new Agent({ connect: {`. When upstream changes that
  text the build fails on purpose; find the `Agent` construction again and
  update the patch, or drop it when upstream already forces HTTP/1.1.

A native wrapper package can be newer than `@opencode/core` names when the root
`overrides` holds the same version as the staged wrapper
(`@parcel/watcher` today). Once the new core names that version or a later one,
remove the override and pin the core's version.

Set `opencode.url` in `flake.nix` to the same `vX.Y.Z` tag and run
`nix flake update opencode` from the OpenChamber root. Include `flake.nix` and
`flake.lock` in the bump. OpenChamber's Bun cache derives from `bun.lock` through
bun2nix; OpenCode's dependency hashes come from the pinned upstream source.
There is no hash-baking workflow to repair a mismatched pin after merge.

`nix flake update opencode` only rewrites the lock. Local `nix build`, `nix eval` and `nix flake check` can be expensive. CI's `nix-eval` builds `.#openchamber` and `.#openchamber-desktop` on all three systems including aarch64-darwin.

The OpenCode `node_modules` hash comes from the tag's `nix/hashes.json` unless
the per-tag table in `flake.nix` (`hash = { "vX.Y.Z" = { <system> = ...; }; }`)
overrides it. OpenCode's bot refreshes `hashes.json` on `dev` after a release,
so a tag usually ships stale hashes. With authorization to push and run CI, one run supplies the hashes:

1. Commit the bump, push, and run `gh workflow run nix-eval.yml --ref <branch>`
   once.
2. Each failing job's log (`gh run view <id> --log-failed`, grep `got:`) gives
   that system's hash. Replace the old tag's entry with one for the new tag
   holding all three `got:` values, commit and push.
3. A hash-only correction needs no repeat `nix-eval`. The `got:` values
   are what Nix computed, and the next CI run on that branch (the merge into
   `main`) checks them. Investigate and recheck independent failures.

Building OpenCode's own flake in Docker (`node_modules_updater`) gives a
different hash, because it uses OpenCode's nixpkgs and Bun, not ours.
