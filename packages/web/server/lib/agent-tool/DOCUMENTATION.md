# Managed OpenChamber Agent Tool

## Purpose

`watch.*` controls the current tool session's incoming reports. The owner is
the actual invoking session, even if the call carries another context session.

This module exposes OpenChamber to agents as typed OpenCode custom tools. There
are two, because controlling sessions and driving a page are separate intents
the user can want independently:

- `openchamber` — projects, sessions, worktrees, and showing a file to the
  user (`file.open`). Enabled while the persisted `agentControlToolEnabled`
  setting is not `false`. `machines.list` names the machines available to this
  agent. Session creation, model and project reads, session listing, usage and
  schedules accept `target: { kind: 'node', node: '<id or name>' }`. Omitting
  it uses the caller's machine. `session.list` with `mine: true` lists owned
  children on all machines unless a target is explicit. Only `session.create`
  accepts `auto`. Session actions by ID go to the machine holding that session.
  The tool's descriptions (and the workflow tool's script description) say
  nothing about other machines: they are static plugin text, and a computer
  whose machines all have agents off must not advertise them. How to use
  another machine is session guidance, given only while one allows agents
  (`../session-knowledge/DOCUMENTATION.md`, *Other machines*).
  `session.create`, `session.send` and `session.fork` share the dispatch
  allowlist. `accepted-input.ts` drops `directionId` and `tracks`, which leads
  of earlier versions still send.
- `openchamber_schedule` — the `schedule.*` actions of the same control
  service, for scheduled tasks. Enabled while `agentScheduleToolEnabled` is not
  `false`. It used to be part of `openchamber`; reading settings sets it to
  `false` once for someone who had switched the control tool off
  (`settings-runtime.js`), so the split hands nobody a tool they turned off.
  The owner machine stores and runs the task. A paired hub must use the
  authenticated agent route; the destination checks its tool setting and
  project trust before calling its scheduler.
- `openchamber_web` — looking at and interacting with the page in OpenChamber's
  browser panel. Enabled while `agentWebToolEnabled` is not `false`.
- `openchamber_notify` — `notify.send`, a notification to the user through
  `lib/notifications/emit-route.js` (same limits and rate window as
  `POST /api/notifications/emit`). Off by default: enabled only while
  `agentNotifyToolEnabled` is `true`, and the control service refuses the
  action when the setting is off, so a stale plugin cannot keep paging.
- `openchamber_knowledge` — the project's Notes, Todos and Plans, the items of
  the Project knowledge panel (`knowledge.list`, `save`, `delete`, `show`,
  with `kind` naming note, todo or plan; plans are files, so list and save
  give their path and the agent reads and edits them with its own file tools;
  dispatched by
  `../openchamber-control/project-knowledge.js` into
  `../project-context/runtime.js`). On by default: enabled while
  `agentKnowledgeToolEnabled` is not `false`, and the control service refuses
  these actions when it is, so a stale plugin cannot keep writing. Writes are
  attributed to the session OpenCode reported, never to a payload field.
- `openchamber_render` — `render.page`, a self-contained HTML page (`html`,
  `title`) the chat draws inline above the agent's answer, such as a chart or
  table. The page travels in the call's input, which OpenCode stores and
  syncs, so the server keeps no copy: `../openchamber-control/render-page.js`
  only checks the input (`html` at most 200,000 characters so the callback
  body stays under its 1 MB limit, `title` at most 120) and the setting.
  On by default: enabled while `agentRenderToolEnabled` is not `false`, and the
  control service refuses the action when it is, so a stale plugin cannot
  keep drawing. The tool description points at UI blocks for tables and
  charts because a model choosing how to show data reads it, and with only a
  page named, a weak model drew HTML for a plain comparison. A question is
  asked with `ui`, which looks the same whatever model writes it, so the
  descriptions send questions there before `html`. When to draw is stated only
  in the line every session carries
  (`../session-knowledge/DOCUMENTATION.md`, *When to draw a page*), along with
  the mockup exception: a mockup of the user's own project takes its look from
  that project's code. The tool description keeps the look rules agents broke
  most (no page background, no outer card, theme variables). How to write the
  page is the `html` input's description: layout, boxes, the theme variables
  the chat injects (`packages/ui/src/components/chat/message/parts/htmlRender.ts`;
  change both together), how a page with its own colors, such as a project
  mockup, keeps clear of them (a color on all its text and a background of its
  own, since the injected base stylesheet colors unset text and the frame is
  transparent), image files by path from anywhere on the machine as
  the image grant route allows. Only complete local paths written literally
  in the HTML are found and inlined before the page runs; the sandbox cannot
  read paths assembled at runtime. The description gives the authoring pattern.
  It also names the temporary directory to save a screenshot in
  (`os.tmpdir()/opencode`) so it stays out of the project. How
  to ask on a page is the `awaitAnswer` input's description; `answerLater`,
  a boolean the plugin normalizes like `awaitAnswer`, returns at once and is
  not a wait here (no call registration, no `timeout: false`), see
  `../openchamber-control/DOCUMENTATION.md`.
  With `awaitAnswer` the call waits for the user's answer on the page. The
  plugin sends the call id (`context.id`) with the callback so the server can
  find the waiting call when the chat answers it, and copies the answer into
  the call's metadata (`metadata.openchamber.answer`), so every client shows
  the page as answered. The route keeps the response of a long call alive
  (*Why a long call's response starts before its result*), and the waiting
  callback also sends Bun's `timeout: false`. While the call waits, OpenCode holds any chat message
  for that session until the call returns, so the plugin registers a
  `session.prompt` hook: the user's prompt for the session aborts the
  waiting call, which returns `{ answered: false, reason: "chat" }`, and the
  agent reads the message next. Two kinds of prompt leave the wait running.
  The first is an agent's: its metadata names a sending session in the
  `openchamber.promptedBy` record `session.send` writes (a non-empty
  `sessionID`), or it is a run of OpenCode's own scheduler
  (`experimental.schedules`), an ordinary steer prompt marked
  `schedule: { id }` with a non-empty `id` (`isAgentPrompt` in `render-page.js`, embedded with
  `toString()`). The second has `delivery: "queue"`, which OpenCode delivers
  only after the turn. The user can still move an undelivered prompt between
  queue and steer, also one sent as a steer before the page appeared, and
  OpenCode does that without running the prompt hook again. So the plugin
  remembers the inbox ids of all the user's prompts until they are delivered
  and follows the inbox events (`ctx.event.subscribe`):
  `session.inbox.delivery.changed` to `"steer"` for one of them ends the wait,
  `session.inbox.delivered` or `session.inbox.cancelled` forgets it, and
  `session.deleted` forgets all of that session's. Every other prompt, the TUI's and the
  API's included, counts as the user's. OpenChamber's own background wakes
  (extension waits, dispatch results, pull request watches, restart resumes)
  arrive as synthetic messages, which never reach this hook. Known limits:
  - An agent's `session.send` whose prompt is a slash command (`/review`) goes
    to `client.session.command` (`dispatchPrompt` in
    `../openchamber-sessions/routes.js`), which sends no sender metadata, and
    OpenCode's command endpoint has no metadata field. The command's prompt
    therefore counts as the user's and ends the wait.
  - The user's undelivered prompts are remembered in the plugin's memory
    only. When OpenCode reloads the plugin while a prompt is queued, moving
    that prompt to steer later leaves the wait running until the user answers
    the page.

  A message sent before the page appeared fired the hook too early; the
  server finds it in the inbox instead (`render-page.js`).
  With `share` the page also goes to other people by link and PIN through the
  relay, and their answers come back later as messages
  (`../share-pages/DOCUMENTATION.md`). The `share` input and the description's
  one sentence about it exist only while sharing is available
  (`materializePlugin({ includeShare })`, decided in
  `../opencode/managed-config-file.js` with `isSharingAvailable`): in
  enterprise mode without a pinned relay the agent never hears of it, and the
  managed config is rewritten when the policy changes.
- `openchamber_image` — `image.generate`, images made or edited by the image
  model the user chose in Settings (`../openchamber-control/generate-image.js`).
  Off by default: enabled only while `agentImageToolEnabled` is `true`, and
  the control service refuses the action when it is not. Never behind Code
  Mode, like render: the chat draws the images in place of the call's row from
  its stored result, which an `execute` script would hide.
- `openchamber_secret` — `secret.run`, `secret.request`, `secret.forget` and
  `secret.list`.
  Its description and parameters live in `secret-tool.ts`, under names of
  their own, since `label` means something else in the web tool. `secret.run`
  asks OpenCode's shell permission for its command line in the
  plugin, before the call reaches the server: `ctx.permission.assert` with
  action `shell`, the line `secretRunCommandLine` draws as the resource and
  `<program> *` as the pattern to save, so the session's shell rules apply as
  to any command and a deny never shows a card. The plugin embeds the server's
  `secretRunCommand` and `secretRunCommandLine` with `toString()`, so the line
  the user approves is the one the card shows; a malformed call fails before
  anything is asked. The refusal `assert` throws is rethrown, since a plain
  rejection ends the agent's step. Only a call from this tool reaches the
  server as `secretRunAuthorized`, and secret actions use the session OpenCode
  reported, so no payload field can reach another session's remembered values.
  `secret.request` is a
  card where the user types one secret the agent asked for (`label`, `reason`,
  optional `placeholder`). Both wait, and so does a `secret.forget` with
  `saved: true`, which the user confirms on a card, with the same plugin machinery as a page
  with `awaitAnswer` (call id, the kept-alive response, `timeout: false`, the `session.prompt` hook
  that ends the wait when the user writes in the chat and leaves it running
  for an agent's or a queued prompt, the inbox events for the user's prompt
  moved to steer, and the inbox check
  for a message sent before the card appeared). `secret.list` waits on
  nothing: it names the saved secrets and answers, so the chat never ends it
  as a card. The value never
  travels through the call: the chat posts it to the server, which writes it
  to a private file, and the call returns only `{ status, file }`
  (`../openchamber-control/secret-request.js`). Direct, never behind Code
  Mode, because the chat draws the card from the call. On by default:
  enabled while `agentSecretToolEnabled` is not `false`, and the control
  service refuses the action when it is, so a stale plugin cannot keep asking.
- `openchamber_usage` — `usage.read`, the provider quotas Settings → Usage
  shows (`../openchamber-control/usage-read.js`): every configured provider's
  result as the page gets it, without `accountLabel`, or one with
  `providerId`. Off by default:
  enabled only while `agentUsageToolEnabled` is `true`, and the action reads
  the setting on every call and refuses while it is not. Each call runs the
  page's readers again, so the description tells agents to read once per
  decision and that a rate-limited provider answers with its last sample. It
  sits behind Code Mode like notify, since the chat draws nothing from its
  call, and its catalog line says to read it when the user asks about limits
  or a model choice depends on them, never before every task.
- `openchamber_terminal` — `terminal.list` and `terminal.read`, the terminal
  panel read-only (`../openchamber-control/terminal-read.js`): the terminals
  open in the session's folder and one's retained output as plain text. Off by
  default: enabled only while `agentTerminalToolEnabled` is `true`, and the
  action reads the setting on every call and refuses while it is not. A read
  copies the replay the panel's `attach` snapshot sends
  (`../terminal/runtime.js`), never raw PTY bytes, converted to plain text
  without colour or other control sequences, and the runtime caps it
  (512 KiB retained, at most 256 KiB of text per read); nothing is typed,
  started or stopped. Only this callback reaches the actions: the ordinary
  control route refuses `terminal.*`. VS Code has no such tool, since the
  plugin is not injected there. It sits behind Code Mode like usage, and its catalog line says to
  read it when the answer is in a terminal the user is looking at.
- `openchamber_actions` — `actions.list`, `actions.run`, `actions.logs` and
  `actions.stop`, the project's actions the actions menu runs
  (`../openchamber-control/project-actions.js`). Off by default: enabled only
  while `agentActionsToolEnabled` is `true`, and the actions read the setting
  on every call and refuse while it is not. The runtime builds that module from
  its `projectActions` dependency and calls it itself, outside the control
  service. A run is the same command terminal the menu starts, marked with the
  session OpenCode reported, so the actions take that session like secrets do
  and never a payload's `contextSessionId`. Its description and inputs live in
  `actions-tool.ts`.
  Behind Code Mode; the session context tells an agent about the tool only in a
  project that has actions (`../session-knowledge/`).
- `openchamber_workflow` — `workflow.*`, scripts that fan a large task out to
  many agents, run by OpenChamber (`../workflows/DOCUMENTATION.md`). Off by
  default: enabled only while `agentWorkflowToolEnabled` is `true`, and the
  workflow runtime refuses every action while it is not. How to write a script is the `script`
  input's description, read while the agent writes one, for the same reason
  render's page rules sit on `html`. With `roundPlan` or `workflow.advance`,
  the managed callback takes the calling session ID and resolves its directory
  itself. A context override cannot redirect a round to another owner.
- `openchamber_workflow_answer` — `workflow.answer`, how a workflow agent
  asked for a schema answer hands it over. The `answer` input is a JSON object
  rather than JSON text in a string: as text, models escaped JSON inside JSON
  and some looped until their output budget ran out. Registered with the
  workflow tool, but the managed config denies it in every session
  (`managedPermissionRules`) and only the session of such an agent allows it,
  so no other session carries its declaration. Direct, never behind Code Mode:
  the agent's prompt names it,
  and the sessions that see it are the ones that need it.
- `openchamber_report` — `report.send`, how a session another agent runs
  states where it stands as its turn ends: `state` (`done`, `waiting`,
  `needs-decision`, `failed`) with `summary`, plus `waitingFor` for a wait.
  `waitingOn` selects the IDs to follow. Optional `minutes` gives the board
  an estimate without setting any timer. Use `question` for
  a decision and `waitOver` when an earlier wait has ended
  (`../openchamber-control/session-report.ts`). A report that cannot reach
  the server (no connection at all) is sent again every half second for up
  to a minute: after a restart OpenCode wakes sessions before the server
  listens, and a lost report left the parent without the child's status.
  Only this tool repeats, since a report written twice changes nothing and
  another action that may have run must not run twice. Registered with the control
  tool, because `ownWork` exists only there, and gated like the workflow
  answer tool: the managed config denies it in every session and only a
  session created with `ownWork` or handed to a lead allows it
  (`OPERATOR_CHILD_RULES`), so no other session carries its declaration.
  A subagent of such a session copies that allow rule with its parent's
  permissions until the lead runtime strips it, so each plugin's `context`,
  `compaction` and `generate` hooks (`REPORT_SUBAGENT_HOOK`, and the bridge's
  gate for an external OpenCode) also remove the tool from any session with a
  `parentID`: a subagent reports to the session that started it.
  Direct, never behind Code Mode: the session's standing note names it, and
  one call at the end of every turn should not take a script to write. The
  callback takes the session OpenCode reported, never a payload field, so one
  session cannot report for another. Its description and inputs live in
  `gated-tools.ts`, next to the workflow answer tool's and the deny rules.
  For a Squad worker, both plugin variants replace the model request's
  report schema with `workerReport` from `../pools/contracts.ts`. The registered
  tool accepts `progress` so OpenCode can validate a worker call before
  execution. The ordinary operator sees its original four states. The plugin
  captures the session's `poolFence` before the first HTTP attempt and sends
  it outside model input on reports and Squad calls. Retries keep that fence,
  the message id and the tool call id, even when the session takes new work.
  OpenCode uses the `edit` permission for `opencode_worktree_remove`. Squad
  workers still edit source, so the request hook hides that tool and the
  execution hook removes its required directory if a call reaches it.

Both default to on, are toggled in Settings → General → OpenChamber Tools, and take
effect in the running OpenCode within a couple of seconds: OpenChamber rewrites
the plugin, whose files OpenCode watches, and the managed config file (see
`lib/opencode/managed-config-file.js`). Installs where the user's own
environment sets `OPENCODE_CONFIG` fall back to `OPENCODE_CONFIG_CONTENT`,
which is fixed until OpenCode restarts. The plugin is still rewritten there, so
a toggle applies the same way (checked live on OpenCode 2.3.2). What waits for
the restart is what only the config lists: whether the plugin folder is loaded
at all, so the first tool turned on after a start with none and the last one
turned off, and whether OpenCode's own image and automation tools are off.
Each tool carries only its own actions and
only the parameters those actions use, so turning one off removes its inputs
from the schema rather than leaving them visible. The plugin is injected only
when OpenChamber launches and owns the OpenCode process, and not at all when
both settings are `false`.

- `openchamber_interim` (`interim-note.ts`) — how a subagent says the turn it
  ends is only a pause for its own background work. It takes no input and
  never calls the OpenChamber server: it marks the session in a registry that the bundled OpenCode
  publishes as `globalThis[Symbol.for("openchamber.subagent.interim")]`, and
  the bundle then leaves that report unread in the parent's inbox
  (`packages/web/opencode-server/DOCUMENTATION.md`, *Why a declared interim note
  waits in an agent-run parent's inbox*). An OpenCode without the registry gets
  no such tool. Only a subagent whose parent is a top-level `ownWork` session
  is offered it; a subagent copies its parent's metadata, so the check reads
  the parent. Any other tool call or a new message clears the mark, so a
  question or a result that follows is delivered at once. Models skipped the
  tool when only its description named it, so the result of a shell command
  that goes to the background reminds such a subagent of it.
- `openchamber`, `openchamber_schedule`, `openchamber_web`,
  `openchamber_memory`, `openchamber_knowledge` and `openchamber_notify` are
  registered with `codemode: true`, behind OpenCode's Code Mode `execute`
  tool; there is no setting for it. On `scripts/tool-use-bench` with three
  models this cut the first request of a session by about 30% with the same or
  better use of the tools, and one provider's tool-call streaming stalled on
  their direct schemas. `openchamber_render`, `openchamber_secret`,
  `openchamber_image` and `openchamber_workflow` use Code Mode on hosts with
  nested chat cards (`card-tools.ts`). Other hosts keep direct calls. A
  script without a visible row, including a background check, can call
  `workflow.status`, `workflow.result`, `workflow.list`, `workflow.check` and
  `secret.list` through the usual session-scoped callback. These reads need no
  card.
  All other actions of the four tools require a visible row before the
  callback. Only the host can mark a call as visible. The result
  adds saved image paths or the proposed run ID to the row; no secret value
  or command output goes into card metadata. `openchamber_workflow_answer`,
  `openchamber_report` and `openchamber_interim` stay direct for the reasons in their entries above.
- Behind Code Mode each tool also registers a namespace of its own name with
  a one-line description (`toolNamespaces`). The catalog always
  lists namespaces with their descriptions but tools only within a small
  budget, and with large MCP servers connected ours showed as bare rows such
  as `openchamber_web (1 tool, none shown)`; agents asked to open a page in the
  browser panel fetched it instead and said they had no browser
  (`scripts/tool-use-bench`). The line also carries a use the session guidance
  does not state, where it is always seen, rather than only in the tool
  description the agent reads after choosing the tool. OpenCode 2.6.7 lists a
  tool by the first sentence of its own description and leaves its namespace
  line out of the prompt, so that sentence carries the use too (see the plan
  entry below). Names and paths stay as
  they are: agents call `tools.openchamber(...)` straight from the session
  guidance, and both a control tool renamed into a shared namespace and one
  with the other tools nested under it made them stop calling it.
- The plugin accepts the action's inputs either inside `parameters` or beside
  `action`, because models produce both shapes; an explicit `parameters` object
  wins on a conflict. It trims `action` once where it builds the arguments, as
  the server and the chat do, so a padded `" secret.run "` meets the same
  permission check and wait rule as `secret.run` instead of skipping them. Rejecting the flattened shape turned a call that plainly
  carried a `url` into "url is required", which reads as a broken tool rather
  than a malformed call. The schema declares the inputs only inside
  `parameters`. The input schema leaves fields open so OpenCode delivers
  flattened inputs and unknown names to the adapter. The callback checks
  names for the resolved action and in nested records before dispatching.
  An error names the refused field and the expected keys. The action still
  validates values, requirements, and source-specific objects such as wait
  arguments. Empty fillers (`null`, `""`, `false`, `[]`, `{}`) for unused
  fields in a tool's shared parameter list remain compatible: some models
  fill the whole list. A misspelled name still fails, even with an empty
  value. `secret.run` checks field names before requesting shell approval too.
  Stale `wait` or `timeout` on session actions still explain how to get a
  result without waiting inside the call.
  Older leads can still send `news` to `lead.digest` so the action can
  explain its retirement and apply the other fields in the same call.
- A new action input needs both its declaration in the tool's shared schema
  and its name in the action's allowlist. Cover the new field with a valid
  call so it cannot be documented yet refused.

### Why scheduling is its own tool and not part of `openchamber`

Scheduling is a separate intent from running sessions, and its ten inputs
(`taskId`, `name`, `daily` ... `disabled`) rode in the control tool's schema on
every request. As its own tool it can be switched off by someone who never
schedules, and each schema lists only the inputs its actions take. The rest of
the control tool stays one tool: its actions share `sessionId`, `directory`,
`prompt` and `model`, and split apart they would repeat them.

### Why the inputs are declared once and not beside `action` too

Copying every input to the schema root would let the descriptions reach a
model that fills in the flattened shape, but outside Code Mode the schema
ships with every request: the copy costs about 8.7k characters per turn when
all tools are on, and the flattened calls already work through
`additionalProperties`.

### Why every tool is generated from one template

Both tools speak to the same callback with the same envelope; only the action
set, the inputs and the description differ. One template keeps the transport,
metadata and failure handling identical, which is what the caller depends on.

## Runtime flow

1. The OpenChamber HTTP listener binds and publishes its authoritative port.
2. `materializePlugin()` writes the plugin under
   `<instance-dir>/agent-tool/` and returns its directory; the managed
   config layer lists that directory in `<instance-dir>/opencode.managed.json` and
   rewrites the file whenever a tool setting changes. `<instance-dir>` is
   `<data-dir>/run/instances/<server-pid>/` (`../opencode/instance-dir.js`):
   the plugin carries this server's tool declarations, so a second server on
   the same data dir must not overwrite it (#4470).
3. `createChildEnv()` adds a random per-child token and the callback URL to the
   managed OpenCode child environment. They are present even while every tool
   is off, so a tool switched on later can call back without a restart. The URL
   points at loopback, except when the listener is bound to one concrete
   address (`--host <ip>`): that socket does not answer on loopback, so the URL
   uses the bound address instead. The limit failover plugin
   (`../limit-failover/`) calls back with the same address and token, and its
   route checks them with `authorizeRequest`.
4. The plugin calls `POST /api/openchamber/agent-tool` with its typed input and
   the session id OpenCode gives the tool; OpenChamber resolves the session's
   directory on its own side.
5. The route delegates the fixed action allowlist directly to the shared
   OpenChamber control service. The CLI uses the same service through its
   authenticated HTTP adapter, so Goal Mode ordering, CLI wait behavior,
   result delivery, partial-failure reporting, and scheduled-task contracts
   have one owner.
6. While the `openchamber` tool is on, the plugin also hooks OpenCode's
   `compaction` and asks `POST /api/openchamber/agent-tool/lead-compaction`
   (same address and token, route in `../session-lead/server.js`) whether this
   compaction is a lead's sleep compaction. A summary in the answer becomes the
   compaction's result and OpenCode makes no model call; no summary, or any
   failure to ask, leaves the compaction to the model.
7. Each action definition owns a short presentation title and a separate
   agent-facing description. The generated schema uses the description to state
   required inputs or one non-obvious behavior, while completed calls use the
   short title in native tool metadata.

## Agent context budget

Every tool's description, action descriptions and input schema ride in every
request, so each rule is stated once, in the fewest words that keep it, at the
level where the agent needs it: the tool description says what the tool is
and the few rules that hold for every call, an action description its required
inputs and one non-obvious behavior, a parameter description its format,
default and when to set it. Field names and JSON types carry the rest.

- Every tool description stays within 2048 characters, which a test enforces.
  Claude Code before 2.1.296 passes an MCP tool description on only up to
  2048 characters (4096 after), and the plugin that runs it uses whichever CLI
  the user installed; the input schema reaches the model whole. A rule that
  only matters while writing one input, such as the page layout rules on
  `html`, is that input's description.
- The tool exposes one shared parameter object rather than repeating parameters
  in a large per-action union.
- The action schema carries `enum` and no `oneOf`. A node combining `enum` and
  `oneOf` is valid JSON Schema, but some OpenAI-compatible gateways reject it
  and answer with an empty completion instead of an error. Using `enum` alone
  avoids the gateway collision while preventing OpenAPI 3.0 / Gemini schema
  normalizers from collapsing `oneOf` to its first element. Action descriptions
  are folded into the property description.
- A tool with a single action (render, notify) declares `action` as a plain,
  optional string and always runs its one action. A weaker model put the whole
  render call into `action` as a JSON string, title included, with the html
  beside it; the strict action list refused that before the tool ran, and every
  retry sent the whole page again. Such a string is revived, and its fields
  fill only what the call did not already carry.
- Obvious fields rely on their names and JSON types. Parameter descriptions are
  reserved for formats, dependencies, scope, and behavior that cannot be safely
  inferred from the field name.
- `title` carries no description in the shared map because it means a session
  title in the control tool. Memory states what its own `title` is: left
  undescribed, the model had nothing to go on and sent `name` for it
  repeatedly.
- Session dispatches never wait. An agent that needs the outcome sets
  `returnResult`: the call still returns at once, with
  `resultDelivery.status: 'pending'` and a note telling the agent not to poll
  or sleep, and the session's final answer is delivered into the calling
  session when it finishes (`../dispatch-results/`). The schema carries no
  `wait` or `timeout`, and the adapter answers a stale `wait`, `timeout`, or
  `lastAssistant` on a dispatch with a usage error naming `returnResult`
  (`agentOnlyUsageError`). `session.messages` does not wait either: it reads
  what is there. The control service keeps `wait` for the CLI only.
- Boolean inputs cross two checks. The generated adapter normalizes exactly
  the strings `"true"` and `"false"` for the fields the calling tool's own
  parameter schema declares `type: 'boolean'` (derived from that schema at
  generation time), because a harness can stringify a boolean on the way and
  every downstream `=== true` would read it as false. Every other value keeps
  its identity, and the server check still refuses it: the plugin forwards raw
  JSON, so a field declared `type: 'boolean'` in any tool's schema that arrives
  as anything else fails the call with a usage error naming the field
  (`nonBooleanParameterError`), before any action runs. A callback that
  bypasses the adapter is refused the same way, so the strictness never depends
  on the plugin having normalized first.
- `parameters.link` for `session.link` can arrive as a JSON string even though
  the schema declares an object (#4591). The generated entry parses it once
  before the merge and keeps the result only when it is a plain object;
  anything else reaches `linkInputSchema` unchanged. The knowledge tool's
  `dependsOn` gets the same treatment, kept only when the parse is an array: a
  model sent it as a JSON string beside the action, where the schema gives it
  no type. No other field is revived, so prompts and titles that happen to look
  like JSON stay text.
- The description draws the line against OpenCode's own `subagent` tool:
  `subagent` when the agent delegates part of its own task and wants the
  answer for itself, `session.*` when the user asks for a separate session
  they will follow and talk to.
- The tool exposes only agent-relevant actions
  (`OPENCHAMBER_AGENT_TOOL_ACTIONS`): `schedule.status` stays CLI-only because
  `schedule.list` already returns scheduler status, and enable/disable are one
  `schedule.toggle` action driven by the `disabled` boolean.
- The tool description frames intent: created sessions and scheduled tasks are
  user-facing work the user follows up with. The agent must not decide on its
  own to delegate parts of its current task, but an explicit user request to
  create, send, or schedule always wins, even when it relates to the current
  task (strict models otherwise read the old unconditional "never delegate" as
  a hard ban and refused user-requested sends).
- Optional behavior switches (`worktree`, `pullRequest`, `goal`, `agent`,
  `variant`, `returnResult`, `lead`) state their default and an explicit "only when
  the user asks" rule so agents do not invent worktrees, goal mode, or result
  deliveries the user never requested.
- `agent` has one exception to that rule: both descriptions tell the agent to
  pass `build` for a task that edits files, because the default can be plan
  and a worker started in plan cannot write anything. `session.create` without
  an agent takes the project default, then the Chats or global default, then
  OpenCode `default_agent`, then `build` (`resolveDefaultSelection` in
  `../openchamber-sessions/routes.ts`). A scheduled task this tool creates in
  a new session always names its model, so it skips those settings and gets OpenCode
  `default_agent`, then `build`. The defaults themselves stay: sessions an
  agent starts follow the same defaults as the user's own new chats.
- `pullRequest` is a pull or merge request number in the project. The session
  starts in a worktree made from it the way the New worktree dialog makes one
  (`../git/DOCUMENTATION.md`, *Worktree creation from a GitHub pull request*);
  everything else about the request is resolved on the server.
- `session.moveToWorktree` moves the calling session (or `sessionId`) into a
  new worktree of its repository (`../openchamber-sessions/worktree-move.js`).
  `worktree` is required there and `startRef` defaults to the repository's
  default branch; `existingBranch` checks out a branch that already exists
  instead, local or remote (`origin/feature`), and cannot be combined with
  `branch` or `startRef`. `carry` names the files whose uncommitted changes
  go along; nothing else moves. The tool description introduces
  the move: what it does, when a checkout looks busy,
  and that whether to use it depends on how the user works, so the agent asks
  first unless the request already calls for separate work. It also says
  why to prefer it over `git worktree add` (the session moves along). It is an
  introduction on purpose. It used to be a rule in every session, with a
  setting to move unasked, and that made one person's workflow everybody's.
  The session context names the branch (`../session-knowledge/`), and
  OpenCode tells the agent when it changed between its messages, which the
  agent cannot see for itself.
- Detailed combination rules are enforced by the shared control service and
  returned as actionable usage errors only after an invalid call. Per-action
  examples and a repeated per-action parameter schema are intentionally omitted.

### Why the plugin removes some of OpenCode's own tools

While the control tool is on, the plugin's tool transform removes
`opencode_worktree_create` and `opencode_models` (`OPENCODE_TOOLS_REPLACED_BY_CONTROL`).
OpenCode registers its tools before config plugins and replays transforms in
that order, so the removal reaches them, and a removed tool leaves the Code
Mode catalog too. Two ways to do one thing made agents pick by accident:
`worktree_create` checks out a detached copy of the current commit and leaves
the session behind, so on someone else's branch it starts from their commits,
where `session.moveToWorktree` and `session.create` with a worktree branch
from the default branch. `models` searches the whole catalog; `models.search`
does the same without the models the user hid in the picker and with
favorites and recent models first. `session_move`, `session_rename`,
`worktree_list` and `worktree_remove` stay: the control tool has no
equivalent, and `session_move` is the only way to move a session into a
directory that already exists. OpenCode's system line that points agents at
`session_move` after creating a worktree stays with them.

### Why a rule about when to act lives only in the session context

When to link an issue, save a memory or draw a page is stated once, in every
session's context (`../session-knowledge/`), and no tool description repeats
it. A trigger has to reach an agent that has not thought of the tool yet: told
only in the `session.link` action, an agent investigating an issue never linked
it, and with the rule in the session context the next agent linked the issue
first thing (2026-10-02). The tool descriptions carried a second copy of each
trigger, which cost about 2,000 characters per request and pushed two of them
past the 2048-character cut.

### Why the place to save a plan is in the catalog line, the first sentence of the description and a note beside the Plan mode text

OpenCode's Plan mode text names `~/.opencode/plan` as the only place for plan
files, and the Project knowledge panel does not read it. An agent asked to
save a plan followed that text with its file tools and never opened the
knowledge tool's description (#7465). So the destination sits in the tool's
`toolNamespaces` catalog entry, in view before a tool is chosen and shared by
the managed plugin and the bridge for an external OpenCode. OpenCode 2.6.7
does not show that entry for this tool. Its prompt lists the tool by the first
sentence of the tool's own description, so that sentence carries the
destination as well, and the rest of the description repeats it for an agent
without `execute`, which sees no catalog. The sentence names the revision too.
Asked to revise a plan in Project knowledge, an agent refused and wrote a
second file in the Plan mode folder (#9525), and `save` with the plan's id and
`expected` replaces a plan whole. Plan mode refuses a file edit outside its own
folder, so the description sends an agent to a plan's file for an edit only
outside Plan mode.

The catalog alone was not enough. The reminder says "write them only in", and
`glm-5.3-flash` still wrote a file in 2 of 5 saves. So both plugins' session
`context`, `compaction` and `generate` hooks put a short note beside the Plan
mode text in each request. After a Plan mode reminder in the history, 8 of 8
saves went to Project knowledge and 8 of 8 requests for a file to the folder.
In the system prompt the same note missed 1 of 8, so a reminder in the history
gets its own note after it. OpenCode 2.6.7 sends the Plan mode text in three
shapes, and the note takes the shape of what it follows:

- A user message that opens with `<system-update>` or, before OpenCode 2.4,
  `<system-reminder>` gets a user message in `<system-update>` tags.
- A system message in the history, which is how 2.6.7 sends the text after a
  switch to Plan mode, gets a plain system message. OpenCode wraps system
  messages in `<system-update>` itself for a model without native system
  messages, so tags of the note's own would nest. OpenCode also joins every
  instruction block that changed in a turn into one such message, separated by
  blank lines, and the agent block comes last. A switch to Plan mode in the
  turn the date changed, a tool came on or the environment changed therefore
  sends that text first and the Plan mode text after it.
- The system prompt of a session that began in Plan mode gets a new last part.
  The existing parts stay as they are, because OpenCode keeps each instruction
  source's text in the metadata of its part.

OpenCode 2.6.7 keeps a session's first system prompt for the whole session, so
a session that began in Plan mode still carries the Plan mode text after a
switch to Build and back. The helper appends the note on every request whose
system prompt carries that text, whichever agent runs now, so the system
message is the same on every turn and the cached prefix stays valid. After a
switch back to Plan mode a request holds the note twice, once in the system
prompt and once after the new reminder, about 400 characters. A guard that
skipped the system prompt once the history had a note dropped it from the
system prompt on that turn and changed the cached prefix. Compaction and
`generate` requests, which reuse a turn's cached prefix, carry the same note.
The helper reads `draft.system` without a guard: the plugin types of OpenCode
2.2.4, the minimum, and of 2.5.1 declare it on all three drafts, and 2.6.7
passed it to each.

The note leaves Plan mode's folder to a user who asks for a file, and goes when
the tool is off. The Plan mode text says to discuss a plan in the conversation,
and saving every plan would change what Plan mode does for everyone, so the note
names only a plan the user asks to save, and how to revise one: `save` with the
plan's id and `expected`. Given a note that said "save or revise" and gave no
id, MiniMax M2.5 left a second plan beside the old one in 6 of 9 revisions,
because `save` without an id creates a plan. What a model does with a
plain request for a plan is its own call. The Plan mode text itself stays as
OpenCode writes it: OpenCode finds the reminder
in the history by its exact text and appends another when it is gone. The
helper matches the opening line, `You are in Plan mode.`, at the start of any
line of a system message or system prompt part, and at the start of the text
inside a user message's wrapper tags; should that change, the catalog line and
the first sentence of the description remain.

### Why the terminal is its own tool, off by default

A terminal is the one surface here whose content the user did not write for the
agent: it may hold a token they pasted, a password prompt, or a log line from a
service they are debugging. Leaving it inside `openchamber` would hand it to
every session the moment that tool was on, which is on by default. Its own row
makes the trade visible and reversible, the same shape `openchamber_image`,
`openchamber_notify` and `openchamber_usage` use, and the setting is read again
on each call so a materialized plugin cannot outlive the decision.

It sits behind Code Mode like usage: two actions with a short result are worth
one namespace line in the catalog, and the catalog line says when to read it —
the answer is in a terminal the user is looking at — so an agent does not
sample the panel on every task.

### Why project actions are their own tool, off by default

Running an action starts a process on the user's machine, often a server that
binds a port, so it is a trade the user switches on, the same as the terminal
reader; inside `openchamber` it would arrive with a tool that is on by default.
A run the agent starts belongs to the agent: the user's own run of that action
is never replaced or stopped, a run call while it goes answers with whose run
it is, and `actions.stop` refuses any run another session or the user started.
The rules sit in the service, so the description only states them.

### Why a long call's response starts before its result

A call that waits for the user, or runs a command for up to ten minutes, has no
result for longer than `fetch` allows. The bundled OpenCode runs on Node, whose
`fetch` ignores Bun's `timeout: false` and ends a request after five minutes
without response headers, or without a body chunk after that: the card closed
on the user and the agent got "fetch failed". So after `keepAliveMs` the route
sends the headers and then one space per interval, which JSON allows before the
result; the plugin trims it. `Cache-Control: no-transform` keeps the
compression middleware from holding the spaces back. Every action gets it, so a
new slow one needs nothing. It lives in the server because the generated plugin
imports nothing, and raising Node's limit takes undici's own dispatcher.

A waiting call whose connection still breaks (OpenChamber stopped or crashed
while an external OpenCode went on) answers with the tool's connection-lost
note in place of the raw fetch error, which an agent read as a reason to ask
again.

### Why the render callback says accepted before its result

The chat may draw a `ui` page before its call ends, but only one the server
accepted, and the client cannot tell: it would have to repeat every refusal
rule. So once `render.page` waits for the draw, the route sends the headers
early with `x-openchamber-render-accepted: 1`, and the plugin puts
`accepted: true` in the call's progress metadata, where `renderedPage` reads
it. The last progress repeats it, so the page does not turn back into a row
just before the result. An event on the control stream was rejected: it needs
its own store and its own path to paired machines, and can arrive before the
call it names. Code Mode drops nested progress, so the bundled OpenCode passes
a card's progress to its row (`packages/web/opencode-server/DOCUMENTATION.md`).

## Security invariants

- `squad.*` uses the calling `sessionID` even when a payload supplies another
  context. Worker claims and outcomes belong to the server execution channel.

- The callback accepts same-machine requests only and requires the current
  per-child bearer token using a timing-safe comparison. Same-machine means a
  loopback source, or, for a listener bound to one concrete address, a source
  equal to that address: the OS sources a local connection to `<ip>` from
  `<ip>`. A wildcard bind keeps the loopback-only rule, and another machine on
  the network always arrives with its own address.
  `callback-address.js` owns this rule; the repository credential helper
  (`lib/git/repository-credential-runtime.js`) reaches the server the same way
  and shares it. The bound address is read at call time, so a pipe listener or
  one not yet up falls back to loopback.
- The token is never persisted, logged, returned to the UI, or written into
  the materialized plugin.
- The callback's action allowlist is the union of the managed tools' action
  sets, which stays narrower than the full control surface.
- The plugin adds the callback host to `NO_PROXY`/`no_proxy` inside the managed
  child when it loads. Without that, an `HTTP_PROXY` in the child's environment
  would receive a non-loopback callback, token included, because `fetch` has no
  per-request way to skip the environment proxy.
- Inputs map to a fixed action and parameter allowlist. There is no arbitrary
  CLI, shell, route, or URL forwarding.
- Session/worktree deletion and project-path registration are not exposed.
  OpenCode's own `worktree_remove` stays available to the agent, behind the
  `edit` permission, so the control tool's description says only that this
  tool cannot delete.
- A cancelled turn aborts the session's in-flight actions. OpenCode 2 gives a
  plugin tool no abort signal and the plugin's request stays open, so the
  server tracks in-flight actions per session and the event dispatch in
  `server/runtime.ts` hands every session event to `processSessionEvent`, which
  aborts them when the stream reports `session.idle` with `aborted: true`; the
  abort signal then reaches the shared service as before. A dropped HTTP request
  still aborts as well. The same function releases a session's answer waits on
  `session.idle` and `session.error`, and stops its project action runs on
  `session.archived` and `session.deleted`.
- A call the user stops ends as a stopped call: when `context.signal` has
  aborted, the generated `execute` rethrows instead of returning an `ok:false`
  envelope. Since OpenCode 2.3.0 a tool that reads its signal stops
  cooperatively and whatever it returns is recorded as the result, so an
  envelope would store a completed call, and the chat drops a completed page
  or secret card that is not `ok` (`renderedPage` in `lib/opencode/tools.ts`).

## Result contract

Every completed call returns JSON:

```json
{
  "schemaVersion": 1,
  "ok": true,
  "action": "session.create",
  "data": {}
}
```

Command and operational failures use the same envelope with `ok: false` and
an `error` object. OpenCode-level cancellation can still produce a native tool
error state. No output schema is declared, so the envelope travels as text
content and a result never carries an `output` field: OpenCode rejects a result
that declares output without a schema.

## Runtime parity

- Web and Desktop managed OpenCode: injected automatically.
- External OpenCode selected with `OPENCODE_HOST` or skip-start: not injected,
  because OpenChamber does not control that process environment.
- VS Code: not injected; the extension owns a separate OpenCode lifecycle.
- Hosted and Capacitor mobile clients use the server's managed OpenCode tool
  when connected to such a server; no tool runs in the client runtime.

## The calling tool is part of the request

Each generated tool sends its own name with every callback. Models routinely
drop the namespace their tool's name appears to supply — `openchamber_memory`
asked for `memory.read` gets called as `read` — and resolving the bare name
inside the calling tool's action set makes that unambiguous even where it is not
globally (`delete` belongs to both schedule and memory). OpenCode checks a call
against the tool's schema before it runs, so the action `enum` lists each bare
name that means one action of that tool, after the full names, and the
generated plugin turns it into the full name.

Resolution never reaches outside the tool that asked: `open` from the memory
tool fails rather than driving the browser. An unresolvable action answers with
the actions that tool actually has, because an error that only says
"unsupported" leaves the model to guess a second wrong name — which is exactly
what happened before this existed.

## TypeScript boundary

`callback-address.ts` accepts listener and socket addresses as strings, null or
undefined. An absent host and a wildcard bind use loopback. Normalization keeps
the existing trimming, case folding and IPv4-mapped IPv6 handling. Its callers
are this folder's runtime and `../git/repository-credential-runtime.js`; imports
keep their `.js` specifiers.

`answer-wait-plugin.ts` holds the plugin source of a call that waits for the user,
`keep-alive.ts` the kept-alive response. `runtime.ts` owns the callback envelope, plugin options, dependency contract
and result envelope. Action fields remain unchecked until their owning service
validates them. `AgentToolInput` extends the control service's `ControlInput`
with the adapter and tool-specific fields. Execution options and successful
results come from `../openchamber-control/service.js`; partial failure fields
retain the unchecked types exported by `../openchamber-control/error.js`.
Express uses `../shared/http-contracts.js`.

The injected execution and directory-resolution callbacks are optional typed
functions, so their presence checks no longer repeat `typeof`. Every `typeof`
in generated JavaScript remains: tool inputs, parsed JSON, callback responses
and the OpenCode permission capability cross an untyped process boundary.
Array and own-property checks remain for revived inputs, parameter selection
and action-title dictionaries, including names inherited from Object.

The runtime imports action definitions, workflow limits, render and secret
helpers, sharing limits, shared guards and the callback-address helper. Its
external inputs are HTTP JSON, socket addresses and authorization headers,
listener host and port, the injected session-directory resolver, and the control
service's returned values and thrown failures. The generated plugin additionally
reads callback URL/token and proxy environment variables, tool inputs, session
hooks, inbox events, permission capabilities and HTTP response JSON. Their
validation and failure handling stay unchanged.

### Why plugin source stays standalone JavaScript

OpenCode loads the generated plugin through a bare dynamic import and requires
a directory with a package manifest resolving its entrypoint. The plugin imports
nothing and declares plain JSON Schema. Its generated comments and source text
remain unchanged by the server's TypeScript conversion.

### Why the answer and report tools are denied in the config and allowed per session

OpenCode applies configuration rules to every agent before reading the session's
own rules. The managed rules deny the workflow answer tool and the report tool
globally, while a workflow agent's session allows the first and a session
another agent runs allows the second. A tool left visible to every session
costs its schema on every request and gets called where the server refuses it.
An external OpenCode has no managed config, so the bridge plugin's `context`,
`compaction` and `generate` hooks remove both from a request unless the
session's rules allow them
(`external-plugin-fragment.ts`). Both plugins also remove the report tool from
a session with a `parentID`, because OpenCode copies a parent's rules into a
subagent and the allow rule would otherwise reach it.
