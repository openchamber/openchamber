# OpenCode adapter

## Ownership

This module owns official OpenCode SDK calls and translation from wire records
to the shared UI domain model. Sync owns transcript membership and store writes.
Wire session and message shapes stay inside this adapter. Stores and rendering
consume the domain model across web, desktop, VS Code and both mobile clients.
The domain model also exports integration connections, authentication methods,
form fields, answers and conditions, and permission effects for shared UI consumers.
Tool-name branching belongs in `tools.ts`; unknown plugin and MCP tools retain
generic rendering.

## Invariants

- `hook-notice.ts` validates hook results on arrival and when reading an
  Activity part. Only the [public result fields](../../../../web/server/lib/hooks/DOCUMENTATION.md#timeline-results)
  and bounded execution metadata survive projection. Unknown results keep the
  execution status. Malformed hook messages cannot fall through to generic
  plugin Markdown. SessionStart context has no `hookNotice` and stays separate.
- Hook consent keeps the original form identity and decision values. The host
  snapshot carries the proposed command, purpose, reason and optional read
  scope. Show a wider scope only for an explicit `session-read` choice with
  matching tool metadata. `session` always means the exact action. A snapshot
  can retain only the hook consent marker. Voice and Overview use the localized
  approval label for unknown formats and omit the original form text.
- A shell row and the `execute` first-line fallback keep up to 400 characters of
  the first command or script line, cut before a split surrogate pair; the row
  truncates at its real width. The earlier 100-character cap left wide rows half
  empty. OpenChamber tool labels stay capped at 100. The Subagents panel cuts
  these previews back to 100 (`PANEL_COMMAND_LENGTH`), because it appends the
  tool timer and agent/model after them on one truncated line.
- `getSessionMessage` reads only the requested session. Pins, message references
  and linked-message existence checks must retain this strict behavior.
- A cold history read can ask an OpenChamber proxy for the transcript window
  in the first page. A short page is terminal unless the individual response
  confirms it was cut. A host capability alone cannot confirm that an older
  server inside an isolated space cut the page.
- Inline raster images on prompts enter history as a Blob and an identity
  derived from the part ID. Chat previews lease browser URLs while mounted
  and revoke them on cleanup. Restoring a prompt to the composer or replaying
  it to another model encodes only those attachments at the destination.
- Session media reads check the MIME type supplied by OpenCode before fetching
  blob bytes. Only raster images and video types can become preview URLs on
  the app's origin, including when the server runs in an isolated space.
- A `file://` video has no inline bytes to count. When restoring a prompt,
  `historyFilesForDraft` combines it with the next saved-copy note only when
  the note matches its name, disk path and exact byte count. Edit and Fork
  then restore one disk attachment. An unpaired reference keeps its unknown size.
- `getToolContentMessage` is reserved for `completeToolContent`, which checks
  that the displayed transcript already holds the message and a shelled result.
  It projects the result into that transcript without changing other readers.
- Ancestor reads follow only server-provided `parentID` links after a message
  404. At most 32 sessions, including the requested session, are read. An ended
  or cyclic chain, the limit, a missing session or a runtime switch returns the
  first message 404. Other errors stop the walk and propagate unchanged.
- A runtime switch during a successful read also discards that response. Sync
  independently checks runtime identity and transcript membership before writing.
- A send that switches the session's agent first reads the folder's agent list.
  Sync also passes the agent when the session already sits on one the folder's
  loaded catalog lacks, so that session gets the same check.
  An agent missing from it throws `AgentUnavailableError` before any switch,
  the model included. A failed or empty list lets the switch through. The class
  lives in `agent-unavailable-error.ts`, so code that only reads the error does
  not load the client.

### Transport and authoritative state

- Every mutation in a multi-request send checks the captured runtime identity.
  A switch after context admission or a cancellation note must stop the remaining
  requests before they reach another server.
- An expiring send, such as a voice turn, also checks its owner during selection
  and before the first context or prompt write. Once the context is submitted,
  ending capture lets the matching prompt follow. Runtime checks stay active.
- Directory-scoped reads and location eviction name the folder the user is
  working in. An unscoped location request starts or evicts OpenCode's own
  working directory, including its MCP servers.
- Read cancellation and deadlines remain active through JSON body delivery.
  Manual signal composition retains both the caller's cancellation and the
  timeout on WebViews without `AbortSignal.any`. Long-lived streams are excluded.
- Folder trust refusal suspends the request until an answer. Saved trust permits
  a retry, including trust saved in another window; a decline remains a refusal.
  `folder-trust-fetch.ts` owns this wait and retry for every client request.
- `LocationNotFoundError` stays outside the HTTP 404 tag map. Permission readers
  interpret 404 as settled, so mapping a missing location to it would let
  auto-accept fail open. Other permission and form read failures preserve state.
- A transport failure leaves a mutation's outcome unknown because the server
  may already be running it. Only a routing failure proves nondelivery.
  `sendMessage` resends a prompt only after a failure that proves OpenCode
  never received it, with the same message ID, up to four times, and starts no
  resend later than 10 seconds after the first attempt, however long an
  adapter held each attempt. That proof is the
  `x-openchamber-error: opencode-unreachable` header, which `validateRuntimeResponse` turns into an undelivered transport
  failure (`markUndeliveredTransportFailure`); the server's CORS answer exposes
  it to the packaged clients' origins (Electron, Capacitor), which fetch
  cross-origin. Two adapters send it, and only
  for `POST /api/session/:id/prompt`: the web server proxy
  (`packages/web/server/lib/opencode/proxy.ts`), when it held the prompt
  through an OpenCode restart or its connection to OpenCode was refused or the
  host did not resolve; and the VS Code bridge (`bridge-proxy-runtime.ts`),
  when OpenCode was not up or the same connection errors stopped the forward.
  Web, desktop (its embedded server), hosted mobile, Capacitor and the relay
  tunnel all reach OpenCode through the web server proxy, so they get the same
  header. Every other 503 or 504, a connection reset, a timeout, a relay
  stream that died and a fetch that rejected in the browser leave the outcome
  unknown and are never resent: OpenCode may have admitted the prompt, and a
  cancel from another client removes its inbox row, so a resend with the same
  ID would run a cancelled prompt again. Those failures, and a resend that
  fails that way, go to the caller's confirmation read
  (`sync/DOCUMENTATION.md`, item 8). A refusal ends the resends with that
  refusal; "Skill not found" then falls back to the skill instruction.
  Resends exhausted fail the send as a definite failure, so it rolls back.
  Stop on the session (`abortSession`) ends the resends before the interrupt
  goes out, so the prompt fails as not delivered instead of starting once
  OpenCode is back.
  Sends to one session run one after another on the runtime instance they were
  captured on (`inSessionSendOrder` in `prompt-resend.ts`): a later send's
  model and agent writes and synthetic context wait until the earlier prompt
  is admitted or failed, so they cannot change what it runs with. The composer
  passes `resolveSelection`, so which writes a send skips is decided after
  that wait, against what the session runs on then. `sendCommand` takes the
  same place in that order, without resends. Every synthetic record
  `sendMessage` admits before its prompt gets an ID from this client,
  recorded by `noteSentMessage` as the sync layer records each local row's
  ID, so the reducer can tell the send's own context (Magic Prompt
  instructions, the skill fallback instruction) from another client's
  records when the prompt's echo comes late. Each request
  of a send, including every resend, first checks that runtime instance, so a
  switch away and back stops it; a send captured on a runtime the user left
  does not hold back sends to the new one, and other sessions never wait. The
  server-owned message queue (`packages/web/server/lib/message-queue/runtime.ts`)
  delivers on the server and does not use this path.
- Directory probes distinguish missing from unknown. Batched probes share a
  request within the admission window, respect the server's cap and resolve as
  unknown across a runtime switch. Filesystem stats describe OpenChamber's
  machine; only OpenCode's own refusal proves its working folder is gone.
- Home and chats roots belong to the same valid server response. The injected
  desktop home applies only to the local runtime. A failed read cannot use the
  legacy fallback for a server that omits `chatsRoot`; the home route resolves
  against runtime state at call time, before client rebinding completes.
- Failed activity reads remain distinct from authoritative empty maps. The host
  snapshot covers its own sessions; isolated-space sessions require their space's
  snapshot. Host timestamps use `serverTime` for elapsed time and staleness so
  device clock skew cannot change activity.
- Providers for an isolated space come from the host in the space's originating
  project, where project-defined providers exist. Models and defaults come from
  the space. Provider inventories include image models so image-only providers
  remain visible, while chat pickers exclude those models.

### Identity, projection and event ordering

- Client-minted IDs use OpenCode's ID format so optimistic records reconcile in
  place with server records by identity; transcript order never comes from IDs
  (`sync/DOCUMENTATION.md`, rule 10). ID and JSON helpers stay
  independent of the client so local state creation does not load transport or
  inherit a mocked client.
- Domain agent `name` holds the wire ID used for writes; `displayName` holds the
  wire display label. Catalog model IDs take precedence over provider API model
  names because derived models can share an API model name.
- An explicit default thinking level travels without a variant, clearing a
  previous effort. It compares equal to OpenCode's recorded `"default"` variant;
  a domain `null` variant must not reach the wire.
- Page projection and live events produce identical part identities and tool
  states. Text and reasoning ordinals count separately by kind, and tool parts
  use call IDs. A text item followed by another content item is sealed even
  while its message remains open, keeping its final line visible after reload.
- Use the provider request's start time for live and stored assistant messages so replay leaves their sequence intact.
- Inbox projection marks user and synthetic rows pending until a delivery event
  or a history read confirms them. An enqueue echo does not prove delivery.
- Local interrupted message and tool closures yield to later server completions.
  A stopped or failed turn and a bare status update carry different evidence;
  question replies veto recovery, while cancellation needs tool-specific evidence.
- Session switches and archive events retain the server's update timestamp to
  prevent older reads from rolling them back. Viewed watermarks name the idle
  transition the viewer saw so a later completed turn stays unread.
- Execution-start arrival time uses the device clock. End events retain a known
  start and supply a fallback only for streams joined late. Shell completion
  matches by `shellID` because the start-derived message ID is unavailable then.
- Event translation remains pure and explicitly accounts for every closed wire
  event variant. Only open-ended plugin RPC frames reach the default branch;
  adding an upstream event must expose an exhaustiveness failure. PTYs retain
  their own transport, and only session-tagged shell commands affect turns.
- Turn order comes from OpenCode's per-session `durable.seq`, never from event
  times. `wire-admission.ts` keeps the newest sequence one event stream has seen
  per session and reports a turn start or end that is not newer as stale; the
  event pipeline drops it before translation (`sync/DOCUMENTATION.md`, *Why turn
  boundaries follow OpenCode's sequence and not the client clock*).
- Config folding preserves named entries from lower-priority documents. Policy
  decisions read every document because the effective document retains only the
  last policy list. Policy ordering and legacy resource spellings mirror
  OpenCode. The pinned OpenCode returns a connected Console workspace's config
  as one more document, so its policies are read too; that document can come
  without a file path, and Settings then names no deciding file.
  Provider policy matching uses the server's config paths to follow Windows
  case-insensitive matching even when Settings runs on a different device.

### Transcript and result contracts

- Message lookup walks cursor pages until a match or exhaustion. Callers that need proof of absence, such as `/fork`, follow the server cursor with the default page size. An explicit limit makes the SDK adapter drop the cursor on a short page, which cannot prove exhaustion. These lookups reject a repeated cursor or an empty page that promises more history. They also verify the anchor of an empty continuation: OpenCode returns an empty page both at the start of history and when a concurrent revert deletes the anchor. If that record no longer exists, the read fails. Other lookups stop at a repeated cursor. Evicted history resumes from the oldest retained message using OpenCode's cursor format.
- Revert preflight reads past the shelled UI window through the exact stage
  boundary, with full assistant snapshots. It checks the union of paths from
  those snapshots and paths restored from an already staged revert's original
  tree. A missing boundary fails the check. Restore without staging a new
  boundary needs only the original snapshot paths.
- Conversation-only rewind uses the bundled server's
  `/api/session/:id/revert/conversation-only` route. The runtime transport carries it
  through the normal OpenCode bridge; an unsupported response never falls back
  to `session.revert.stage` with `files: false`. The OpenCode 2 wire format
  preserves the legacy `partID` field across restarts and stock CLI reads.
  The reserved `openchamber:conversation-revert:v1` value is distinct from
  legacy `prt_` IDs and identifies a conversation-only boundary.
- `ServerCapabilities` reads `/api/version` for the host,
  `/api/openchamber/node/version` for a paired machine, and
  `/api/spaces/<id>/version` for an isolated space, keeping capability state
  per runtime and upstream. Capabilities listed in `pendingCapabilities`
  (such as while OpenCode is starting or restarting) and failed or malformed
  reads remain unknown (`undefined`), so rewind actions stay disabled instead
  of falling back to one-click file rewind. Capability requests abort after 15 s
  (or on invalidation) so a stalled fetch or body read clears in-flight state
  and becomes eligible for retry. Subscribers and retry timers are tracked per
  scope key; transient failures and pending capabilities retry with bounded
  exponential backoff and on window focus/visibility, and a scope's timer
  cancels immediately when its last subscriber unmounts. Runtime reconnect, host
  stream disconnect/gap, `server.connected`, server restart, and node or space
  stream connect/disconnect/gap invalidate only the matching scope and advance
  its observable revision; an older in-flight answer cannot restore invalidated
  state. `api.session-revert-conversation-only.v1` enables the 2-mode rewind
  menu; its confirmed absence keeps standard file-restoring rewind as the
  direct action. A server that answers without `pendingCapabilities` predates
  this contract (v2.11.0 and earlier) and has no read that tells whether its
  OpenCode has the route, so both modes stay offered there. The dedicated route
  answers the user's own choice: it rewinds, or refuses without changing anything.
- Context records are admitted before their prompt or slash command. Visible
  context IDs precede the prompt ID. A staged revert commits before any context
  is admitted because committing deletes records beyond its boundary. The
  pre-send callback runs after context admission, immediately before dispatch.
- Skill mentions resolve composer names to server IDs. Missing names retain the
  caller's instruction fallback. A skill disappearing before admission permits
  retrying the same message ID without that attachment.
- Cancellation notes explain the user's stop without forbidding future work or
  resuming the session. Grouped shell stops post one note before concurrent
  kills. `job.cancel` requests `quiet: true` so OpenCode 2.6.4 and later skip
  the second notice that would wake the agent. A failed note stops nothing; a failed kill leaves successful kills in
  effect. A runtime switch after the note leaves work running on the old server.
- Synthetic running-subagent entries are client-only and cannot be revert or
  fork boundaries. A report can finish the launch row until an explicit
  follow-up reaches the child. A follow-up that failed with only the requested
  ID owns nothing: the child keeps its running row and report. Later reports belong to the session. Command-started
  children get a standalone report only when their start falls in loaded history
  and no call names them. Older or unknown starts remain reachable in the child
  session list.
- Image tool metadata and synthetic completion messages provide live job
  boundaries. The global job list supplies authority after a stream gap.
- A running shell from the wire keeps the optional call id OpenCode puts in its
  metadata (`RunningShell.callID`); its optional title is only a trimmed
  non-blank shell call `input.description`, never a synthesized summary.
  Our OpenCode plugin asks the model for it, and a call without it keeps the
  raw command.
- Notice rows avoid duplicating context chips, tool completions, child reports
  and specialized cards. Instruction changes appear only for an environment
  move; plugin descriptions remain verbatim. Page answers parse the JSON line
  inside the envelope by splitting on `\n`, since JSON retains U+2028 and U+2029
  and a regex dot stops at them. Notices during work belong to that step's
  Activity rows.
- A collapsed tool row retains status, times, input, metadata and error when its
  result is shelled. Live events and history retain only an integer `exit` from
  the tool's `native` fields. A shell can finish with a nonzero code and still
  have status `completed`. The row shows only a nonzero code, and a known failure
  reason takes its place.
  Finished read and skill calls discard result bodies. Their file links and
  failure details use the fields the row already has.

### Catalogs and tool input

- Model catalog reads, including image models, wait for the plugins of each contributing location.
  After an empty plugin list, a successful empty `debug.location.list` allows
  the read to proceed for backends without native locations. Native OpenCode
  registers the location before answering the plugin request, so a cold
  native catalog still waits for activation. An inventory probe runs alongside
  plugin polling, so neither a stalled probe nor a transient plugin retry failure
  delays a native catalog after activation. A successful empty probe can release
  a stalled plugin retry. A failed inventory probe does not bypass the wait.
  A failed plugin read is retried only while the inventory probe is pending.
- Integration snapshots belong to the runtime and the directory they were read
  for (the Providers page reads for the project selected in Settings), and are
  provisional when Settings opens. A read first waits for that location's
  plugins (`requireLocationPlugins`), because a location OpenCode has not opened
  yet lists no integrations until they load. Credential writes, credential and integration events, config invalidation, and unreplayed stream gaps trigger replacement reads for mounted Providers pages;
  earlier reads cannot overwrite later ones. A failed web-search-provider read
  keeps integrations visible rather than filtering out possible model providers.
- Plugin inventories throw on failed reads. Checks retain the last outdated
  flag for an individually unreachable target, and updates send one target per
  request because a batch failure would obscure which plugin failed. Updates
  obey the configured spec without rewriting it or adding implicit `@latest`.
- Tool input parsing retains independently valid fields and entries. It mirrors
  server boolean string normalization, nested-parameter precedence and render's
  spilled-action recovery so a page the server waits on also appears in chat.
  Other multi-action tools do not recover spilled actions. Shared-page JSON text
  is decoded once, as on the server.
- A question call's `questions` sent as JSON text or as one object reads as the
  list OpenCode repairs it to before the tool runs (`askedQuestions`): OpenCode
  stores the call as the model sent it, so a strict array read left the row of
  a question the user was really asked without its count and its questions.
  A call without `questions` stays unread: OpenCode rejects it.
- Render-page title extraction and secret-run command formatting match their
  server implementations. Waiting pages survive interruption; shared pages
  appear as cards and cannot wait for answers in this chat. User-facing cards
  remain visible with Activity collapsed while they need an answer.
- `scriptCards` projects only rows carrying a host-issued `openchamberCallID`.
  A sole card replaces the script row unless the script failed. Multiple cards
  follow the expandable group in start order. Each has its own status and
  answer. A stopped parent cannot leave a running secret prompt in history.
- A Code Mode call can replace a direct tool row only when exactly one completed
  call supplies the successful script's result. The call's own status remains
  authoritative even when its script catches a failure. Direct-name matching
  joins namespaces with underscores; MCP server lookup uses the longest known
  prefix because server names can contain underscores.
- Web-search provider integrations can exist before they enter the connected
  search list, so `metadata.websearch` identifies them for connection and model
  provider filtering. Unsupported connection forms remain with OpenCode's
  connect flow. Unknown result or consent shapes fall back to generic rendering,
  and failed reads never become empty inventories.
- MCP Apps (OpenCode's `mcp_apps` flag): `mcp-apps.ts` reads the view a tool
  attached from the call's `metadata.mcpApp`, and from each completed row of a
  Code Mode script's `metadata.toolCalls` whose own `metadata.mcpApp` carries
  one (a row holds its inner call's metadata), keyed by the row's
  index so a running script's updates keep each view. Only `ui://` views of
  completed calls count. The host that draws them is `lib/mcpApps`.

## Decisions

### Why a follow-up does not take the child's result

OpenCode can start another run or join one still working. Its background
reports identify the child alone ([OpenCode #62588](https://github.com/anomalyco/opencode/issues/62588)).
The parent transcript supplies a boundary: keep the launch row's report as
it stood before the first follow-up. If none had arrived, leave the outcome
unknown. Matching by arrival time would put a delayed answer on the wrong call.
An older foreground call still owns its recorded result and duration.

### Why unchanged catalog and form types use domain aliases

Integration, form and permission contracts retain their complete SDK shapes
through aliases in `model.ts`. Consumers import these names from the adapter so
an upstream API change has one owning folder without adding runtime conversion.

### Why fresh provider reads wait for post-call requests

Provider, model and default-model reads share one catalog promise per directory
on the active SDK instance. `fresh` waits for any request started before the
call, including another fresh request. Callers waiting on the same read share
the replacement started afterward. Joining an earlier fresh request lost a
second catalog change arriving during that request. Catalog invalidations
coalesce by resource revision above this adapter. Reconnect clears the request map;
obsolete completions cannot remove the replacement runtime's entries.

### Why the Zen provider is renamed in the provider read

OpenCode names the `opencode` provider "OpenCode", or "<workspace> / OpenCode"
after a Console sign-in, and the same sign-in also connects `opencode-go`, so
users read the pair as one provider listed twice. `getProvidersForConfig`
renames it to "OpenCode Zen", which reaches every surface that shows provider
names: Settings, the model pickers, Context and usage. A label on the Settings
card alone was rejected because the pickers would keep the confusing name. The
workspace name stays visible on the provider's Console account. Other Console
providers keep OpenCode's name, where the workspace prefix tells them apart
from a provider connected with the user's own key.

### Why a missing agent stops the send instead of being skipped

OpenCode records any agent name and fails only the next turn, so the send has
to check first. Skipping the agent write and sending on the session's current
agent was rejected: the composer would show one agent while another answered.
The send stops and the composer shows the error, so the user picks an agent.
Before that, the agent picker marks such an agent with a warning
(`components/chat/agentAvailability.ts`), read from the loaded catalog of the
composer's own folder; a catalog still loading marks nothing.

### Why an empty agent list is read again after `model.default`

Since OpenCode 2.2.7 `agent.list` answers before a location's plugins have
registered their agents, so the first read of a folder OpenCode has not started
is an empty list, while `model.default` waits up to 5 seconds for those plugins.
`listAgents` (`folder-agents.ts`) takes an empty answer as not ready, waits on
`model.default` and reads once more, and that second answer is the folder's
list. Committing the first answer made the agent picker mark the session's
agent as missing until `agent.updated` re-read the list. Reading the models
before every agent read was rejected: a warm folder would pay a second round
trip for nothing. When the wait times out the second answer is used as it is
and the `agent.updated` re-read covers the rest; failing the read there would
fail the app's start whenever plugins are slow. A runtime switch during the wait
stops before the second read, so it never reaches the new host with the old
folder. `getLocationAvailability` only probes whether the folder exists, so it
reads `agent.list` once without the wait.

### Why ancestor reads belong to tool completion

A child transcript can list a tool message stored by its parent. Completing an
existing shell needs that result, but broadening strict reads would make pins
and references attribute parent messages to a child and make existence checks
accept messages outside that session's history. All shared UI runtimes use the
same completion path through the runtime-aware SDK transport.

### Why tool shells use capability discovery and not unconditional headers

A restored session can request its first page before discovery completes. Pages
share a bounded wait so the first page can omit large results without hanging
all later reads. Discovery failure remains retryable. A plain-page success after
a header failure disables shells for that runtime; relay connection loss keeps
them enabled because the tunnel has no CORS or proxy header filter.

### Why command blocks use linking notes and not shell metadata

`session.shell` accepts no metadata, so a synthetic note is the durable link
between a reply block and its shell run after reload. The note has no description
to avoid a notice row. A shell row hides only when its reply is loaded, keeping
the result visible somewhere; a run the user stops needs no continuation.

### Why usage details load on demand and not with the report

The initial report sends `tools: "none"` because the server's default summary
scans every tool call. Detail loading recomputes the report using its loaded
range so the counts cover the same window. The viewer's timezone defines day
buckets, and a project filter names an OpenCode project ID.

### Why attachments use OpenCode's temp folder and not the UI's filesystem

OpenCode's temp directory is on the machine its agents can read, including when
the UI and OpenChamber server run elsewhere. Each upload uses a fresh folder to
prevent repeated filenames from overwriting earlier attachments. File names are
restricted to their basename so they cannot escape that folder.
`temp-files.ts` writes a batch one file at a time. A file's bytes may be a
reader called right before its own write, so a batch of large documents holds
one in memory at a time. A caller that passes `runtimeKey` gets a batch that
stops before its next request once the runtime switched, so the rest of one
draft's files never reach the new runtime.
