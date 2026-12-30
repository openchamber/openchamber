# OpenCode runtime behavior

Sections: *Catalogs and providers*, *Sessions and cancellation*, *Tools and message data*.

## Catalogs and providers

Verified against live 2.x servers; re-check on a newer tag before relying on a
gap.

- **A cold location's catalog is not authoritative, and the client waits.**
  Since 2.4.0 no route waits for plugins (#63814): the first model, provider,
  agent or default-model read of a directory not started yet answers an empty
  list (`null` default), and the full one comes once the plugins activated,
  about half a second later on a bare config, announced by `*.updated` events
  with that `location.directory`. `plugin.list` stays empty until the first
  activation ends, so every catalog read first calls `waitForLocationPlugins`
  (`packages/ui/src/lib/opencode/location-plugins.ts` for the UI,
  `packages/web/server/lib/opencode/location-plugins.ts` for the server and
  VS Code, `waitForPluginList` there for raw-fetch readers such as the message
  queue and session warming): it polls `plugin.list` every 25 ms for up to 5 seconds, as
  OpenCode's own CLI does (`packages/cli/src/services/plugin-startup.ts`).
  On a warm location that is one quick request. A failed probe or a runtime
  switch counts as not ready: catalog reads that would commit an empty answer
  throw, readers that only refine (agents, skills) read anyway. `listAgents` reads first and
  waits only on an empty answer; committing the empty list made the agent
  picker flag the session's agent as missing. Server session selection
  (`openchamber-sessions/selection-inputs.ts`) refuses default selection with
  503 when the wait runs out, or when an OpenCode before 2.4 answers
  `ServiceUnavailableError` with `service: 'plugin'`. Recovery after a
  partial read still rides on the events (`markConfigCatalogStale`). A new
  catalog read goes through the wait too.
- **Upstream `generate.*` uses the global config location** (`~/.config/opencode`). The bundled `generateLocationPlugin` honors an explicit directory. Upstream no longer waits for global plugins:
  the first call after start, or after an hour idle, answers
  `ModelNotFoundError` for a model a plugin provides. Small-model generation,
  the VS Code commit-message bridge and `image.generate` retry that error with
  backoff.
- **Plugin providers exist only in the running OpenCode.** Nothing about them
  reaches `opencode.json` or `auth.json`; `/api/provider` is the only view, and
  it strips `options.fetch`, so nothing tells a directly callable provider from
  one that only works through OpenCode. Without a zen login OpenCode sets
  `options.apiKey = "public"` on zen and trims it to free models: those run on
  OpenCode's infrastructure and are called only through OpenCode.

## Sessions and cancellation

- **A session whose directory was deleted** still reads, but location-scoped
  requests answer 404 `LocationNotFoundError`. `STATUS_BY_TAG` does not map it
  to 404 on purpose: `fetchPermission` reads 404 as "settled", which would let
  auto-accept fail open. `POST /api/session/:id/move` works on such a session.
- **A background shell or a subagent has no clean cancel.** `shell.remove`
  kills the process but hands the agent a `Shell.NotFoundError`; interrupting a
  subagent's child session (no job-cancel route) reports "Subagent cancelled".
  Agents relaunch either, so `stopBackgroundShell` and `stopSubagent` post a
  cancellation note to the agent first.
- **Subagents always run in the background since 2.3.0.** The `subagent`
  call settles at once with `metadata.status: "running"`, and the parent gets
  a `<background-result kind="subagent">` report every time the child goes
  idle (`<subagent>` before 2.4.0; `background-result.ts` reads both). Foreground calls exist
  only in older history; `readBackgroundSubagentChildID` tells the two apart.
- **Any session created with `parentID` reports to its parent** (2.3.0):
  every busy period that ends with an assistant message sends a `<background-result kind="subagent">`
  report into the parent's inbox and wakes it for a model turn, whoever
  prompted the child. There is no opt-out (`subagent.notify` was removed in
  #63413). A session OpenChamber runs and collects itself, such as a workflow
  agent, is created without `parentID` and linked by metadata
  (`workflows/DOCUMENTATION.md`).
- **A plugin tool that reads `context.signal` opts into a cooperative stop**
  (2.3.0): on the user's Stop the signal aborts and whatever the tool returns
  is stored as the call's result. The `agent-tool` plugin reads it, so its
  generated `execute` rethrows once the signal aborted
  (`agent-tool/DOCUMENTATION.md`).
- **A shell call the user stops fails with the output so far** (2.3.0):
  `metadata.interrupted: true` and `metadata.notice` (the model's note at the
  end of the message). The row shows it as stopped (`toInterruptedShellPart`).

## Tools and message data

- **Built-in tool names moved in 2.4.0.** The image tool is `generate_image`
  (was `experimental_image_generate`, also the image-job notice's `source`);
  automations have their own `automation` namespace (`automation_list` in the
  registry, `automation.list` in Code Mode) and session tools sit under
  `opencode.session` (`opencode_session_rename`, `opencode.session.rename`).
  `opencodeNamespaceTool` reads every form; plugin IDs did not change.
- **MCP skills** (always on since 2.6.0, `experimental.mcp_skills` on
  2.4.2 through 2.5.x): `skill.list`
  returns a server's skill as `<server>:<skill>` with path
  `skill://<id>/SKILL.md` and an empty `content`; the body comes from
  `experimental.skill.file`, and a prompt that attaches one can fail with
  `SkillLoadError` (502). OpenCode caches a read body per digest for the life
  of the process, so testing a failing read needs a fresh OpenCode.
- **Input no longer unarchives a session** (2.4.4, #67365): prompt, command,
  skill and shell leave `time.archived` as it is. OpenChamber restores a
  session itself after a user's prompt, command or skill
  (`sync/user-message-resume.ts`, the `/api/openchamber/sessions/:id/send`
  route); shell, queued auto-sends and guest prompts leave it archived, and
  archiving pauses an active goal (`session-goal/runtime.ts`).
- **Message `tokens` are context-sized** (2.4.4, #67833): the `contextTokens`
  field is gone, and `tokens` already describes the context window, so summing
  them gives the context size directly.
- **A new session without a configured default model takes the last used
  one** (2.4.5, #68099): `model.default` falls back to the model of the most
  recently updated unarchived top-level session, across all projects, before
  the first available model.
- **The model can cancel its own background work** (2.4.5, #68207): the
  built-in `cancel` tool takes the ids from `<background-result>` tags.
  There is still no HTTP route for it, so `stopBackgroundShell` and
  `stopSubagent` keep their cancellation note.
- **ripgrep on the agent's shell `PATH`** (2.4.5) comes only from OpenCode's
  own release builds, which embed `rg`, or from `OPENCODE_RIPGREP_PATH`. The
  desktop's bundled server stages the pinned `rg` and sets that variable; the
  web package does not, so there the shell finds one only on the system
  `PATH` or after OpenCode's grep tool downloaded it.
- **Tool results carry no structured output on the wire.** The UI reads
  `content` text and `metadata`; a tool's `output` schema change (2.3.0 made
  edit/write strings and patch `{}`) does not reach it.
- **`time.firstToken`** on assistant messages (2.3.0, event
  `session.step.first-token`) marks the first output of any kind, a tool call
  included, so it is not a text TTFT.
- **`settings.tls` on a provider** (2.3.0) presents a client certificate on
  model requests only: web fetch, remote MCP servers and OpenChamber's own
  requests do not get it, which is why model discovery presents it itself.
- **`opencode run --agent X` uses the default model**, not the agent's: pass
  `-m provider/model#variant` to select the requested model or a global test default in live batch runs.
