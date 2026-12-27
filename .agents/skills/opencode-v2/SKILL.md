---
name: opencode-v2
description: Use for OpenChamber integration with OpenCode 2.x routes, events, messages, sessions, plugins, providers, managed server behavior or version pins, upstream comparisons and unexpected runtime behavior.
---

# OpenCode 2.x in this repository

A bug report that mentions 1.x behaviour (`/session` without `/api`, `message.updated`
events, `auth.json`, `@opencode-ai/sdk`) describes the old world. Answer from
the 2.x code.

## Where the boundary lives

- `packages/ui/src/lib/opencode/client.ts` — every official OpenCode call the
  shared UI makes; `projection.ts` turns wire shapes into the OpenChamber
  domain model in `model.ts`; `events.ts` translates wire events;
  `plugins.ts` translates the experimental plugin routes; `session-stats.ts`
  translates the experimental `session.stats` usage route; `websearch.ts`
  translates web search (providers, the `websearch` config choice, keys, the
  tool's text result and its first-use consent form). Rendering and stores
  read the domain model. Project missing fields there so callers agree on wire semantics.
- `packages/web/server/lib/opencode/proxy.ts` forwards `/api/*` as-is (2.x
  serves under `/api` itself) and folds OpenChamber-owned session state into
  the records it serves. `env-runtime.ts` resolves the bundled server or CLI launch.
- Plugins OpenChamber generates for OpenCode: `plugin-spec.ts` and
  `agent-tool/runtime.ts`, declared through the watched
  `<dataDir>/opencode.managed.json` (`OPENCODE_CONFIG`), so a settings change
  applies without a restart. Only the binary, port and external toggle restart.
- OpenCode watches `opencode.json` and agent files itself: an edit reaches
  sessions already open, with no restart or new session. Check what loaded with
  `opencode api get /api/agent -H "x-opencode-directory: <project dir>"`.
- Hiding a built-in OpenCode tool from the managed child:
  [references/builtin-tools.md](references/builtin-tools.md).

## Every directory-scoped read starts a location

On 2.x a read through the location middleware builds that directory's
location, and the build starts every configured local MCP server for it. The
location then lives until an hour without session events. Scope location reads to the directories involved in the operation:

- **Which routes:** agent, plugin, model, provider, integration, mcp, usage,
  form, permission request list, fs, command, skill, rpc, pty, shell,
  reference, vcs, websearch, config, location (`protocol/src/api.ts` lists the
  groups with `locationMiddleware`). Session routes resolve the session's own
  location; `GET /api/session`, `/api/session/active`, `/api/credential` and,
  since 2.2.0, `/api/project` are global and start nothing. Since 2.2.0 the
  session update (except generating a title), fork and agent and model
  switches no longer build the session's location either.
- **How the directory travels:** the `x-opencode-directory` header,
  percent-encoded, or a `location[directory]` query. A `?directory=` query is
  ignored.
- **A read without one** answers for OpenCode's own working directory, the
  user's home for a managed OpenCode, and starts a fleet there. The UI reads
  through `opencodeClient` with the current directory; server code with no
  directory of its own uses the lifecycle's `getDefaultOpenCodeDirectory()`,
  the last-used directory it warmed at startup.
- **Fan-out is the failure:** a loop over every project, worktree or store
  directory starts one fleet each. A refresh after a catalog event re-reads
  only the directories the events named that this app has opened; they are
  already running, and one it never opened has nothing cached to refresh.
- **Releasing one:** 2.x has no `/instance/dispose`. `DELETE /api/debug/location`
  (`client.debug.location.evict`) with the directory disposes that location;
  `GET /api/debug/location` lists the running ones and starts none.

A report of processes multiplying, memory climbing with MCP servers enabled,
or MCP servers starting in projects nobody opened: trace cold starts with [the MCP probe](references/mcp-spawn-probe.md).

## Workarounds for what 2.x cannot do

Retire a workaround when the upstream path preserves the behavior it covers. A matching route name alone can hide missing semantics.

- **Archive entries an older OpenChamber kept**: `packages/web/server/lib/openchamber-sessions/session-archive.ts` pushes
  `archive-store.ts` entries to OpenCode after start
  (`packages/web/server/lib/openchamber-sessions/DOCUMENTATION.md`, session archive state).
- **1.x sessions created after the one-shot migration**:
  `v1-migration-topup.ts` runs before a managed start. It builds a temporary
  copy of the database holding only the 1.x sessions with no 2.x copy that
  1.x changed after the migration, lets the OpenCode about to start import
  that copy, and adds the rows it wrote to the real database. OpenCode's
  import rewrites every session it walks, so it never sees one already in
  2.x. The bundled server carries the Bun build of that import, since the
  Node build makes it a no-op (`packages/web/opencode-server/DOCUMENTATION.md`).
- **Error bodies**: the generated client drops the body of an HTTP status a
  route does not declare, so session update/delete/archive report the status
  without OpenCode's message or log `ref`.

Prefer a local fix where OpenChamber controls the behavior. Provider-specific
failure handling goes in the managed `limit-failover` plugin, whose
session `retry` hook fires on every failure while attempts remain (non-retryable
ones too, with `decision.retry: false`). Verify an upstream gap against the relevant OpenCode implementation and provider contract. Distinguish an open question about intended behavior from a confirmed defect.

Open asks upstream (OpenCode Slack): declaring 500 bodies on session
mutations; built-in provider plugins setting
attribution headers only when the client has not set its own, so a client can
name itself to a provider (today some plugins overwrite provider-level
headers). Dropped: an import route for missing 1.x
sessions (the top-up imports them on a copy of the database); `agent.list` waiting for plugin
activation (2.4.0 made every route answer at once, and waiting is the
client's job). Check the newest tag before re-asking.

Watched upstream issues, checked on every new tag (status with
`gh issue view <n> --repo anomalyco/opencode`, then the tag's diff):

- **#59605**: `generate/*` runs in the `~/.config/opencode` location since
  #44773, so each call starts a second copy of every local MCP server. Until
  it is fixed, Jev stays off OpenCode's `generate/decisions`; once it is,
  Jev calls can move to that route (`routing/DOCUMENTATION.md`).
- **#59606** (closed): `PredicateQuestion` had no `criteria`. 2.2.7 adds an optional
  `criteria: { true?, false? }` (#62819), so the Jev
  features that ask yes/no questions with true/false criteria
  (`session-work/questions.ts`, `session-goal/audit.ts`) can move once #59605
  is fixed, after re-measuring their wording against OpenCode's prompt.

## Patches over OpenCode's bugs

The bundled server carries patches in `packages/web/scripts/prepare-opencode-server.mjs` and `packages/web/opencode-server/` (reasons in `packages/web/opencode-server/DOCUMENTATION.md`). When assessing a new tag for adoption, check
`git diff vPINNED..vNEWEST -- packages/core/src/filesystem/watcher.ts packages/core/src/filesystem/location-watcher.ts packages/core/src/vcs.ts packages/core/src/mcp/stdio.ts packages/core/src/mcp/pool.ts packages/core/src/session/execution/subagent-report.ts packages/core/src/session/model-request.ts packages/core/src/session/compaction.ts packages/plugin/src/promise/session.ts packages/cli/script/build.ts`
for changes that invalidate a patch or make it redundant:

- **Deleted folder** (`fs.watch` wrapper in `windows-folder-watch.mjs`): goes when `watcher.ts` itself closes
  a watch whose event carries an absolute path, or stops using `fs.watch` for
  folders. Nothing fails when OpenCode changes here, so only this check finds
  a patch that is no longer needed or no longer reached.
- **Unchanged `HEAD`** (`headWatchPlugin` in
  `packages/web/scripts/prepare-opencode-server.mjs`): goes when OpenCode
  ignores a `HEAD` event whose file did not change. Bundling fails when the
  rewritten text is gone: port the rewrite, or remove it if OpenCode fixed the
  cause. The build cannot see a `HEAD` watch that moved to another path while
  the old text stayed, so check that `location-watcher.ts` still subscribes
  with `type: "file"`.
- **MCP pooling defaults and chat `cwd` pooling** (`mcpPoolCwdPlugin` in
  `packages/web/scripts/prepare-opencode-server.mjs` + `packages/web/opencode-server/mcp-pool-cwd.mjs`):
  rewrites `makeEntry` so non-legacy local stdio MCP servers under the managed
  chats root pool under `<chatsRoot>` unless `pool: false` (preserving explicit
  `cwd`), and local servers in regular projects keep `pool: false` unless opted
  in. Remote servers keep OpenCode's own rule (2.5.0 pools them unless
  `pool: false`, legacy or using an `identity`). Bundling
  fails if `makeEntry`, its `pooled` expression, the shared slot's `spec` in `open`,
  or the pool key's `McpStdio.resolveCwd` call changes: port the rewrite, or
  remove it if OpenCode changes its default pooling and chat-directory keying.
  The private fallback keeps the original location directory. Never rewrite the
  `makeEntry` directory: legacy negotiation and refused shared handshakes reuse
  it for private connections.
- **Bundled worker threads** (`workerUrlPlugin` and `workerEntries` in
  `packages/web/scripts/prepare-opencode-server.mjs`): bundles `photon-worker`
  and `claude-folder-worker` as `.mjs` files beside `chunks/`. Bundling fails if
  either specifier or entrypoint disappears, and checking `packages/cli/script/build.ts`
  catches any new worker thread OpenCode adds on a new tag.
- **Directory-scoped `/api/experimental/generate/*`** (`generateLocationPlugin` in
  `packages/web/scripts/prepare-opencode-server.mjs`): rewrites `GenerateHandler`
  so requests carrying `location[directory]` or `x-opencode-directory` resolve
  that project's location instead of `global.config`, while requests without a
  directory keep `global.config`. Lets project-scoped custom providers work in
  Walkthrough and Small Model calls. Bundling fails if `GenerateHandler`'s
  `services` line or handler return statement changes: port the rewrite, or drop
  it when upstream OpenCode honors the request directory itself.
- **Request kind in the retry hook** (`retryKindPlugin` in
  `packages/web/scripts/retry-kind-plugin.mjs`): adds `kind` to the
  `session.retry` event so limit failover can tell a compaction summary from a
  turn, and `sessionModel` to a summary's event so it can tell a separate
  summary model from the session's. Bundling fails when the hook call in
  `session/model-request.ts`, or `selectModel` or `deliver` in
  `session/compaction.ts`, changes: port the rewrite, or drop each field once
  `SessionRetry` in `packages/plugin/src/promise/session.ts` has it.
- **Declared interim subagent notes** (`quietSubagentReportPlugin` in
  `packages/web/scripts/prepare-opencode-server.mjs`, `packages/web/opencode-server/quiet-subagent-report.mjs`
  and the `openchamber_interim` tool in `packages/web/server/lib/agent-tool/interim-note.ts`):
  OpenCode wakes a parent each time its subagent goes idle, also when the
  subagent only waits for its own background command. Under a parent another
  agent runs (`operator-child`), a report the subagent declared interim stays
  unread until something else wakes the parent, for 10 minutes at most.
  Bundling fails when `deliverReport` changes: port the rewrite. Drop all three
  once OpenCode stops waking a parent for such a note, or `subagent_join`
  becomes the default.

- **Packed history** (`sqliteStatementsPlugin` in
  `packages/web/scripts/prepare-opencode-server.mjs` and
  `packages/web/opencode-server/history-pack*.mjs`): rows of quiet sessions can
  hold markers in place of long values, and the bundled SQLite driver puts the
  values back. On a new tag check whether OpenCode reads another field of
  `session_message.data` or `session_part.data` in SQL (`json_extract`, triggers in
  `session/search-index.ts`): a long text it reads there must be added to
  `searchedTexts` in `history-packer.mjs`.

Local tests can verify the watcher logic. The staged server on Windows shows how it handles actual filesystem events. For the deleted-folder watcher, idle CPU should settle near zero after deleting a disposable worktree open in the test app. For the HEAD watcher, repeated access-time changes to `.git/HEAD` should trigger no Git commands and switching branches should still update `/api/vcs`. For other patches the staged server can reproduce the behavior that motivated the patch.

## Settled: ours stays, rejected

Maintainer decisions. A "what's new" report proposes these again only when a
tag brings a capability that answers the stated reason.

- **Kept ours:** the server-owned message queue over the 2.x inbox; OpenChamber's
  git routes over 2.x `vcs` beyond `vcs.get`/`vcs.init`; the `agent-tool`
  plugin over client MCP (`mcp.client`), whose tools are per directory,
  visible to every client there including the TUI, always behind Code Mode,
  without plugin hooks or metadata, and cost one more MCP server per client
  and directory.
- **Rejected:** a `session.context` breakdown card. The route returns raw
  messages, so any per-category numbers would be estimates, and the
  maintainer wants no inaccurate figures.

## Behaviour to expect

For catalog readiness, generation, session and tool semantics, MCP, cancellation, subagents, TLS and CLI model selection see [runtime behavior](references/runtime-behaviour.md).

- **A shell allowlist is code execution** for an agent that reads untrusted
  text. The shell permission check skips declarations (`shell/parse.ts`), so
  `export X=...` or `declare -x` runs unchecked, and an allowed binary then
  runs a program the environment names (`gh`: `GH_PAGER` with
  `GH_FORCE_TTY=1`, `BROWSER`, `EDITOR`; `git`: `GIT_CONFIG_*` such as
  `gpg.program`). CI bot agents (`.opencode/agent/issue-intake.md` and the
  other bots) get `permissions` deny `*` with only read/grep/glob allowed and
  no token; the workflow prefetches into `.oc-context/` and posts the answer.
  Re-check `shell/parse.ts` on the new tag before giving any CI agent a shell.
- **Measuring session loads on real data:**
  [references/session-load-sweep.md](references/session-load-sweep.md).
- **A scratch `opencode serve` started from the app's shell answers 401**:
  the shell inherits the desktop's `OPENCODE_PASSWORD`, which wins over
  `OPENCODE_SERVER_PASSWORD`. Start it with `env -u OPENCODE_PASSWORD` (Basic
  auth user `opencode`).

## Sources of truth

- Reference checkout `~/projects/opencode`, branch `origin/dev` and its
  `v2.x.y` tags (`origin/v2` is abandoned; upstream PRs target `dev`). Elsewhere use a matching upstream tag or installed pinned sources. Flag gaps that prevent verification. Server
  behaviour: `packages/core/src`, HTTP surface: `packages/server/src/handlers/*`,
  wire types: `packages/schema/src`, `packages/protocol/src/groups`.
- Minimum supported version: `MINIMUM_OPENCODE_VERSION` in
  `packages/web/server/lib/opencode/compatibility.ts`; raise it when OpenChamber
  starts depending on a route a newer tag added.
- Pinned version: the `@opencode/*` devDependencies in
  `packages/web/package.json` and `packages/electron/package.json` (`@opencode/server` and the packages the
  bundled server imports, `packages/web/opencode-server`), the four native wrapper packages in `packages/web/package.json` `dependencies` (`@lydell/node-pty`, `@parcel/watcher`, `@ff-labs/fff-node`, `@opencode/pty`), and
  `@opencode/client` and, where present, `@opencode/schema` in the root, ui, web and vscode
  manifests. They move together,
  including `opencode.url` in `flake.nix` (see the bump steps).

## Version changes

See [version changes](references/version-changes.md) for release comparisons and pin updates. Compare affected workarounds, patches and decisions against [runtime behavior](references/runtime-behaviour.md).
