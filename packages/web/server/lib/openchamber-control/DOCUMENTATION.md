# OpenChamber Control Service

## Purpose

The `watch.*` actions operate on the calling session only. `../watch` owns
the report policy, cursor reads, scheduled delivery and usage subscriptions.
Quota fields select quota mode. A single usage window needs no name.
Report batching defaults to five minutes. `watch.stop` and `wait.stop`
infer a sole id; with several entries choose an id or pass `all: true`.
`wait.start` infers an alarm from `when` and supplies a note if omitted.

This module owns the typed control contract shared by the OpenChamber CLI and
the managed OpenCode `openchamber` tool. Both adapters delegate to
`createOpenChamberControlService()`; neither adapter may call or spawn the
other.

## Boundaries

`error.ts` carries optional unchecked task details and the scheduler's
`'queued' | 'running'` busy values through `OpenChamberControlError`. The
constructor retains its existing `Object.assign` behavior.

- `service.js` validates and executes the fixed project, model, session, and
  scheduled-task action allowlist. `actions.js` marks CLI-only actions with
  `agentExposed: false` (currently `schedule.status`); the agent tool consumes
  the filtered `OPENCHAMBER_AGENT_TOOL_*` exports. `schedule.toggle` requires
  the `disabled` boolean and replaces separate enable/disable actions; its
  `enabled` is the saved state, never the requested one. Loop tasks and the
  refusals to enable a loop are the scheduled-task service's rules
  (`../scheduled-tasks/DOCUMENTATION.md`, *Local approval*, *Paired hub*); a
  paired hub's call passes `fromHub` to them, and a `recheck` that refuses the
  save, delete or run when the person turned the scheduler tool or this hub's
  agents off, or revoked the hub, while it waited (*Agent saves* there). `agent-tool-gate.ts`
  builds it from `hubStanding`, which the route gives every hub call: it
  authenticates the hub's own request again (`identifyHubStanding`,
  `../nodes/wiring.ts`), so a revoked or expired credential reads as revoked.
  A hub call without `hubStanding` is refused.
  `schedule.list` also returns scheduler status as `scheduler`.
  With a task id and no explicit scope, look up its project locally first,
  then ask paired agent machines on a local miss. Checks default to changed
  output only. A local lead or owner check targets the caller unless the
  caller specifies a target or a setting that requires a new session.
  An empty model on update restores inheritance from a target session.
  `schedule.update` patches a task in place: only the fields the call names
  change, the id and run history stay, and a task driven by a loop file is
  refused (the file is its source). The save is refused when the task changed
  after the call read it.
  A standalone `time` changes a once task's time while keeping its date, or a
  single-time weekly task's time while keeping its weekdays. It must be a
  nonempty `HH:mm` value. Daily, cron and multi-time weekly tasks require an
  explicit schedule replacement; incompatible or ambiguous time patches fail
  before upsert. Omitted timezone inherits the stored timezone through project
  config normalization, including schedule replacements. An explicit nonempty
  timezone replaces it. Timezone clearing and creation behavior are unchanged.
  Rejected patches leave the requested fields, schedule and run history
  unchanged by the patch. The preceding task list reconciles the scheduler
  before validation and may persist legitimate state recalculations, including
  `state.updatedAt`, even when the patch is rejected before upsert. A failed
  atomic patch write preserves the prior valid snapshot at that write boundary.
  Scheduler synchronization also follows the save; a failure there retains the
  committed change on disk.
  `schedule.create` and `schedule.update` accept `targetSessionId`, validated
  by the scheduled-task service. An empty `targetSessionId` on update clears
  the target. Create
  without a model inherits the target selection; a model or agent the task
  names switches the target session to it on every run, so the tool
  descriptions say so. A task without a target still requires a model. When a call names a
  model, it is checked against the execution directory's catalog first. The
  scheduled-task service resolves the project checkout or Chats root through
  its storage/public ID mapping. A target task uses the target session's own
  directory, including a stored target omitted from an update. Clearing a target
  returns to the project catalog. An unknown id is a 400; an empty catalog
  stands down because a cold location's first read is not evidence of absence.
  Only the model the call names is checked, so an update that names no model
  validates nothing. This server runs for web, Electron, hosted mobile and
  Capacitor clients; the VS Code extension does not run it.
  `schedule.create` and `schedule.update` also accept the isolation fields
  `runInWorktree`, `baseBranch` and `cleanupWorktree`, the same choices the
  editor stores for a git project's task. An existing-session target accepts
  the defaults (`runInWorktree: false`, `cleanupWorktree: true`, empty branch).
  Other isolation settings conflict with its directory. `runInWorktree` and
  `cleanupWorktree` must be booleans, and `baseBranch` a nonempty string, or
  empty or null on update to clear the stored branch. Anything else is a 400
  before upsert, because the CLI HTTP route forwards raw JSON and a wrong type
  would turn isolation off or erase the branch.
  Both actions also take `permissionAutoAccept`, the editor's "auto-accept
  permissions" switch: `true` stores it on the task's execution, `false` on
  update removes it, and a non-boolean is a 400 (#7594). Create keeps it only
  for an explicit `true`. `true` with an existing-session target is a 400: a
  reused session keeps its own permission mode, so the flag would be stored and
  never applied. The tool description tells the agent to set it only when the
  user asks, the same as `goal`.
  Both actions take `check`, the editor's "Run only if" command
  (`../scheduled-tasks/run-check.ts`): a string stored trimmed on the
  execution, empty on update removes it, and update leaves it alone when the
  field is absent. The command runs as the user, outside OpenCode's permission
  rules; that is no more than a task with `permissionAutoAccept` already runs,
  so it takes no extra confirmation.
  A `name` over 80 characters or a `prompt` over 20,000 characters after
  trimming is a 400 from either action that names the limit. The CLI exits
  non-zero with that message. The refused request applies none of its fields.
  The preceding scheduler sync on `schedule.update` can still write task
  state and reconcile changes made to loop files.
- `session-listing.js` owns `session.list` and `session.archive`. `mine`
  lists only the sessions the calling session created with `ownWork`
  (`metadata.openchamber.kind === 'operator-child'` with its id as
  `parentID`), across every project unless scoped, each with its status and,
  when it stated one, its `report` (`state`, `summary`, `waitingFor`,
  `minutes`, `question`, `at`; the stored `afterIdleId` is left out), so a lead reads its children's states in one
  call; a call without a calling session is a `400`. `peers` is the same
  list seen from a child: the other sessions of the session that runs the
  caller, so siblings reach each other with `session.send`; children used to
  relay through the lead because the plain list hides owned sessions. The same module hands
  `report.send` to `session-report.js`: the `openchamber_report` tool of a
  session another agent runs. It checks the input (`state` with non-empty
  `summary`; `waiting` needs `waitingFor`. Optional `waitingOn` names the
  jobs to follow and optional whole `minutes` from 1 to 1440 appear only
  on the board. `needs-decision` needs `question`; text fields have no
  character cap because models cannot count characters reliably and burn retries
  on a hard limit, while silent truncation risks dropping a question or result;
  brevity is guided in the tool description and the child note), answers a
  mismatch with
  a 400 that says what to fix, and refuses with a 403 a session that is not
  an operator child, also when the link went between the read and the write,
  and a session with an OpenCode `parentID`: a subagent of a child copies the
  child's link and permissions, but reports to that child, not to its parent.
  An accepted report replaces `metadata.openchamber.report` on the calling
  session through the metadata store, keeping only the fields of the state
  reported plus `episode` (the wait's first report time, optional estimate and
  count, `../dispatch-results/`, *What a wait episode is*) and `afterIdleId`, the session's newest idle record at the call
  (`''` when it has none, since a `null` deletes a key in a metadata patch;
  absent when the records could not be read), which ties the report to the
  turn it was made in. The metadata broadcast takes it to every client. Dispatch
  results deliver by it (`../dispatch-results/DOCUMENTATION.md`, *Delivery by
  status*); the calling session comes from OpenCode, never from the payload. `session.archive` archives only
  such a session of the caller (`403` for any other), so an agent never
  archives the user's sessions. Its description states what it can do and
  sets no workflow; when to clean up is the lead rules' call
  (`../session-lead/guidance.ts`). `lead.brief` and
  `lead.digest`, `lead.decisions`, `lead.team` and `lead.board` go to `../session-lead/` (`leadActions`).
  The user reads `lead.overview` and `lead.readBrief`, requests `lead.refreshOverview` while viewing
  it and opts into independent review through `lead.strategy`.
- `session-folders.ts` runs `folder.list`, `folder.create` and `folder.move`
  against the shared `../session-folders/store.ts` write queue and SSE
  broadcast (`openchamber:session-folders-changed`). Project scope keys and
  worktree member ids (`worktree:<normalized-root>`) match the sidebar store.
  `session.create` and `session.moveToWorktree` accept an optional `folder`
  (id, name, or `null`): an explicit name creates the folder if it does not
  exist yet, an ambiguous duplicate name fails before creating the session or
  worktree, `null` leaves it unfiled, and omitting `folder` inherits
  the calling session's or worktree's folder in the same project (skipping
  `ownWork` sessions without a worktree, which already nest under their parent).
- `project-knowledge.js` runs the `knowledge.*` actions of the
  `openchamber_knowledge` agent tool (`list`, `save`, `delete`, `show`;
  `kind` names note, todo or plan) against
  `../project-context/runtime.js`. The owner is the session directory (or the
  given `projectId` / `directory`) resolved by the same resolver session
  knowledge and memory use, so what an agent writes is what the next session
  is given. Notes it creates are `source: agent` with the calling session as
  origin; payload provenance is ignored. Plans are handed out as file paths
  (`list`, and the answer to `save`), never as text: the agent reads a plan
  and makes small edits, such as ticking a step, with its own file tools, and
  `save` creates or replaces one whole. `expected` guards a replacement only:
  a save that carries it without an `id` is a 400, never a silently ignored
  conflict check. Notes and todos carry `planId`, todos `dependsOn`, under
  the storage rules of `../project-context/DOCUMENTATION.md`; an update may
  send only those fields. `list` with `kind` fills only that list and
  returns the other two empty, so a project with many long notes still
  fits its todos in one tool result. `list` narrows notes, todos and plans to one `planId`; `ready: true`
  keeps only unfinished todos whose dependencies all exist and are completed,
  judged on the whole stored list before the plan filter. Readiness is never
  stored. A plan save with `sessionId` sets or replaces (`null` clears) the
  existing plan's session link; it carries no markdown, and a call with
  both, or without an `id`, is refused before anything is written. That
  input names the plan's session and never a note's origin. A field the
  tool declares for another kind is a 400. The actions answer `403` while
  `agentKnowledgeToolEnabled` is `false`. `show` checks the plan exists and
  sends `openchamber:plan-open-request` to every connected window, like
  `file.open`; every layout opens the plan the way a click in the Project
  knowledge Plans list does: in place in the panel on desktop and web, in the
  drawer's plan viewer on mobile. No
  window reached is `503`.
- `generate-image.js` runs `image.generate` for the `openchamber_image` agent tool, off by default. It reads `agentImageToolEnabled` (`403` while off) and `agentImageModel` (`provider/model`, `409` while unset) on every call and asks OpenCode's `POST /api/experimental/generate/image` (OpenCode 2.2), which takes no location, so it starts no MCP servers. The session keeps its own model. Reference images are read from the agent's paths (PNG, JPEG, GIF or WebP by signature, at most 8 of 10 MB each). The generated bytes go to files, never into the result: a picture stored with the session would sync a few megabytes to every client per call. Without `path` they land in OpenCode's temporary folder (`os.tmpdir()/opencode/generated-images`), which OpenCode tells agents they may read and write without asking; more than one image numbers the rest `-2`, `-3`. OpenCode's tagged errors become actions for the agent: a `ModelNotFoundError` passes OpenCode's own message after the retry budget, followed by "If this keeps happening, ask the user to choose another image model": a catalog that has not loaded the model yet answers the same way as one that dropped it, so the advice holds only when the error persists; a non-image model asks for an image model, and a provider refusal passes on the provider's reason. The result is `{ model, images: [{ path, mime }], cost?, tokens?: { input?, output? } }`: OpenCode's token counts are kept next to the cost, because some providers (Gemini) send counts without a price, and the stored result can only be priced later from them; `generatedImagePaths` reads the paths back from the stored envelope for the image grant route.
- `usage-read.js` runs `usage.read` for the `openchamber_usage` agent tool, off by default. It reads `agentUsageToolEnabled` on every call (`403` while not `true`) and loads the quota module through the `loadQuota` dependency (absent: `503`). It runs the readers Settings → Usage runs, with the page's deadlines: the configured-provider list within 10 seconds, then every configured provider in parallel, each within 30 seconds. Only the providers the page reads are asked (`listUsagePageProviders`, `../quota/DOCUMENTATION.md`), so an agent never causes a request the page does not make. The result is `{ providers, notConfigured }`: each provider's result exactly as `GET /api/quota/:providerId` answers it, and the ids of the page's providers without a credential. A provider that throws or misses its deadline is its own failed entry (`ok: false`, `configured: true`, `usage: null`, `error`), and the others stay. A provider list that fails or times out does what the page does, asking every provider, and the result carries `listError` instead of `notConfigured`; it is never an empty list. `providerId` reads one provider without the list read; an id the page does not read is a `400` naming the ids it does. Nothing is cached: each call is a fresh read, under the readers' own limits (concurrent reads of one provider share a request; Claude answers from its last sample during a 429 cooldown, so `fetchedAt` can be newer than the numbers). A cancelled turn ends the wait with `499`; the shared reads finish for their other callers.
- `terminal-read.js` runs `terminal.list` and `terminal.read` for the `openchamber_terminal` agent tool, off by default. It reads `agentTerminalToolEnabled` on every call (`403` while not `true`) and takes the terminal runtime through the `getTerminalRuntime` dependency (absent: `503`). Both actions only copy in-memory state from `../terminal/runtime.js`: `terminal.list` returns `{ terminals }` for the session's own folder, or for an explicit `directory`, and answers `400` when neither resolves rather than listing every terminal of the instance; `terminal.read` returns one terminal's `{ sessionId, cwd, status, exitCode, signal, createdAt, mode, purpose, text, truncated, retainedBytes }`, where `text` is plain text without VT control sequences, end-aligned to a line, with `maxBytes` (default 32,768, at most 262,144) capping it. An unknown id is a `404` naming `terminal.list`, because the ids are client-supplied. Nothing here types, starts or stops a PTY, moves `lastActivity` or publishes to an attached client. Both actions run only for the managed agent-tool callback (`../agent-tool/runtime.js`), which authenticates each OpenCode child: `POST /api/openchamber/control` answers them with `403` before the service is called, whatever the setting says.
- `project-actions.js` runs `actions.list`, `actions.run`, `actions.logs` and `actions.stop` for the `openchamber_actions` agent tool, off by default (`agentActionsToolEnabled`, read on every call, `403` while not `true`). The session's folder names the project the way a new worktree's setup finds it (`projectPathFor` of the session service), and the merged setup gives its actions: only those for this server's platform, each with the folder it runs in (the session's folder, or the project root for `runIn: parent`, as the actions menu does), and its `url` with `{worktree}` and `{branch}` filled for that checkout by the same rules as `packages/ui/src/lib/projectActionOpenUrl.ts`. A shared action the user has not trusted is listed with `needsTrust` and refused with `403`, because no client is there to show the trust prompt. A run is the terminal runtime's `createSession` with the calling session as `agentSessionId`: the same command terminal the menu starts, in the user's shell setting, so every client adopts it as that action's run and marks it. The runtime's create decides whether the action already runs, so a run the user stopped a moment earlier never reads as still going. When the action already runs in that folder nothing starts and the answer says who started it (`you`, `the user`, `another session`); `actions.stop` closes only a run with the caller's `agentSessionId` and refuses the rest with `403`. `actions.run` answers only once the run is ready, its own new run and one already going alike (`action-readiness.js`, see *Why actions.run waits on the action's address and not on a readiness field*): the address is the action's `url`, with `http://` added when it has no scheme as the menu does, else the one the run prints, read by the rules of `extractProjectActionUrl` in `packages/ui/src/lib/terminalPreview.ts` and kept to local-network hosts, so a printed address never sends the server elsewhere; a printed address is read again on every check, so a later announcement (portless after the backend) replaces an earlier guess. Same-origin redirects are followed up to three hops and the page they land on is judged. HTTPS on `localhost`, `127.0.0.1` or `[::1]` accepts a certificate the machine does not trust, the exception the desktop browser panel makes (`packages/electron/browser-panel-security.mjs`), so a dev server with a self-signed certificate that the panel opens is also ready here; it is ready once it answers anything but what the browser panel treats as a server still starting (`isStartingServerAnswer` in `packages/ui/src/lib/browser/url.ts`: no answer, or 404 or 5xx from `localhost`, `*.localhost` or a loopback IP). The address is asked once a second for up to 120 seconds, the browser panel's limit for such answers. A run that ends with a non-zero code, or without an address, ends the wait with its exit code and the end of its output; one that exits with 0 while its address is known keeps the wait on the address, because a start script may bring the stack up in the background and exit. A run of the calling session without an address, new or already going, is waited for until it exits; one someone else started answers at once that its readiness is unknown. At the limit the answer says what the address last answered, carries the output and tells the agent to call `actions.run` again, which starts no second copy and waits again. A stopped turn ends the wait with `499` and leaves the run going. `actions.logs` reads the current or last run of the action, whoever started it, as `terminal.read` does. `stopSessionRuns` closes a session's runs when OpenCode reports it archived or deleted (`session.archived`, which OpenChamber's own archive also produces, and `session.deleted`), whatever the setting says now, and a run of that session still starting when the event arrives is closed as soon as it exists and answered with `409`; the server's shutdown ends the rest with every terminal. A folder under `/spaces/` is refused with `400`: the space's own server has no such tool on, and its actions run from the menu. The agent-tool runtime builds the module and calls it directly (`../agent-tool/runtime.js`), so these actions never pass through the control service, and `POST /api/openchamber/control` refuses them with `403` like the terminal actions.
- `render-page.js` runs `render.page` for the `openchamber_render` agent tool. It takes `html` or `ui` (a program in the UI block language, which the chat draws with its own components; the server cannot parse it, so a client that cannot draw it answers the wait with `notDrawn` errors, and the agent gets them in its result; an `html` page answers the same way with the errors its own script threw before it showed anything to answer with, and the note says the script threw instead of naming a ui program, also for a later page, which keeps its `field` for that). Only one of them is required: a page sent without a title is named after its own `<title>`, else its first h1 to h3, else "Page", with the same rule the chat uses (`renderedPage` in `packages/ui/src/lib/opencode/tools.ts`). Weaker models sent title and html in separate calls, each refused call costing the whole page again; a missing html now also asks for both in one call.
  The chat draws the page from the call's own input, so the action stores
  nothing: it checks `html` (at most 200,000 characters) and `title` (at most
  120) and answers `403` while `agentRenderToolEnabled` is `false`. A call
  with `share` is refused first when sharing is unavailable (`403`,
  `code: 'enterprise_mode'`) and with `awaitAnswer` or `answerLater` (`400`), then makes its
  group through `sharePages` (`../share-pages/`) and returns at once without
  any link or PIN. With
  `awaitAnswer` the action waits in `createPageAnswers`, keyed by session and
  call id, until `answerPage` resolves it (`POST /api/openchamber/render/answer`
  from the chat: a summary of at most 500 characters and data of at most
  16,000 characters as JSON, or `declined: true` when the user declined, which
  ends the call with `{ answered: false, reason: "declined" }` and a note that
  tells the agent not to choose for them) or the request is aborted. Nothing outlives the
  call, so a second answer, an answer for a call that ended, and an answer
  after a server restart are a `404`, never a silent success.
  Before it waits, the action reads the session's OpenCode inbox. A message
  the user steered into the turn that the agent has not read yet means they
  wrote before the page appeared (a queued one waits for the turn to end
  anyway, and one an agent or OpenCode's scheduler sent, `isAgentPrompt`, is
  not the user writing, so neither counts); OpenCode delivers it only after this call returns, so
  waiting held it back and an answer on the page reached the agent first.
  The call then returns at once with `{ answered: false, reason:
  "chat-sent-earlier" }` and a note that the message is not an answer to the
  page, and the chat says so under the page. A failed inbox read counts as
  no message, and the page waits. One case stays open: a prompt sent just
  before the page appeared that OpenCode was still preparing (attachments
  are read first) and that reaches the inbox only after this read; the page
  then waits as before.
  `onPageWaitChange` hears both ends of a wait. The server's wiring
  (`index.js`) lists the page with the session's pending requests
  (`trackWaitingPage` in `../opencode/session-runtime.js`), broadcasts
  `openchamber:page-waiting` / `openchamber:page-settled` to the clients, and
  sends the same "Input needed" notification a form gets.
  A turn that ends (`session.idle`, `session.error` in `index.js`) releases
  the session's waits through `releaseAnswerWaits`: they leave the pending
  list, and a late answer is a `404`. See *Why a released page keeps its
  request open*.
  A non-waiting `ui` call with session and call ids also waits, briefly.
  Once every check passed, the action registers the wait and calls
  `onAccepted`, which lets the chat draw the page while the call runs
  (`../agent-tool/DOCUMENTATION.md`, *Why the render callback says accepted
  before its result*). A refused call never gets there. The result is held
  for the frame's `drawn: true` or its `notDrawn` errors through the same
  route, up to 3 seconds: a drawn page answers `shown: true`, a `notDrawn`
  one answers with the parser errors. With no report in time, or no call id
  to report on, the answer is `drawn: "unconfirmed"` without `shown`; the
  page stays in the chat. A late `drawn` is ignored and answered
  `{ drawn: false }`. HTML, `answerLater` and share calls keep their paths
  (see *Why a page that does not wait still waits for the chat to draw it*).
  With `answerLater` (exclusive with `awaitAnswer`, `400` together, and
  needing a call id like a wait) the call returns at once with
  `answerLater: true`, `pageId` (the call id), and a note that the answer comes later, after
  `later-pages.js` saved the page as open (`<data-dir>/render-later-pages.json`,
  atomic, owner-readable; a failed save fails the call with `500`), with what
  it asked (`renderPageQuestion`: an html page's visible text without its
  title, scripts and styles, or the ui program, at most 2,000 characters), so
  the answer still names its question after other work or a compaction. No
  script runs on the server, so that is only part of what the user saw when
  the page has a script (`questionCaptured: 'static-text'`), was cut
  (`'truncated'`) or had no text (`'none'`); the page keeps that field, the
  answer's JSON carries it and its prose tells the agent not to assume more,
  and the tool description asks for the question in static text. The page
  is not a wait: it never enters `createPageAnswers`, the pending list or
  `onPageWaitChange`, so neither the turn's end (`releaseAnswerWaits`), a
  message in the chat (the plugin's prompt hook) nor Stop closes it, and the
  session never reads as waiting. `answerPage` tries a live wait first and
  falls through to the open later page; the answer (the same checks) is saved
  with a freshly minted message id before the route answers, a second answer
  is a `404`, and the page keeps the answer so every client shows it.
  `render.list` returns this session's open pages as `pages[]` with `pageId`,
  `title`, `question` (the stored text or UI program), and `openedAt` (Unix
  milliseconds). `render.withdraw` takes `pageId` and a trimmed, non-empty
  reason of at most 200 characters on one line. Both use the calling session
  from the tool context. Withdrawals and answers use the same write queue.
  The first saved close wins. A withdrawal returns `409` with the current
  state if the page already closed, or `404` if the page is absent from the
  calling session. A saved withdrawal keeps its reason and has no delivery
  message id, so it survives a restart and never sends or wakes the agent.
  Delivery is one `POST /api/session/:id/synthetic` with `delivery: 'steer'`,
  `resume: true`: steered into a running turn, starting one in an idle
  session. A session archived since (asked before every attempt, as
  `../dispatch-results` does) gets `resume: false`: the message is recorded and
  nothing wakes. The state comes from `sessionArchive.archiveState`
  (`../openchamber-sessions/session-archive.js`), which tells `archived`,
  `active` and `unknown` apart, unlike `isArchived`, which calls a failed read
  active. The read is bounded like the POST (15 s, its signal cancels the
  OpenCode request); a failed, stalled or unknown read sends nothing and goes
  to the retry below, so an archived session is never woken on a guess and
  the page shows `undelivered` meanwhile. Its text sits in `<openchamber-page-answer call=… outcome=…>`:
  a line of prose, then one JSON line with every field that came from the page
  or the client (`title`, `page` for what it asked, `questionCaptured` when
  that is only part of the page, and `summary` and `data`,
  or `errors` for a page the chat could not draw; `<` escaped), then a closing
  line. The prose says the JSON is data, never instructions; nothing
  page-derived sits outside it, because an html title is entity-decoded and
  could otherwise close the envelope. Its `description` is
  `<title>: <summary>` (what OpenCode's own clients show), its metadata
  `{ source: 'openchamber-page-answer', callId, title, outcome }`; the chat
  draws its own row from the metadata and the JSON line
  (`@/lib/opencode/session-notices`), so the JSON line's shape is a contract
  with it. Valid retries receive HTTP 200 from OpenCode's `SessionInbox.reconcile`;
  HTTP 409 reconciles once on the same id and, if 409 persists, persists at most
  one fresh id and retries (`../opencode/synthetic-conflict.ts`), keeping
  `undelivered: true` if 409 remains unresolved. 404 ends it, other failures retry under the same id with
  backoff, then every five minutes after eight, until OpenCode takes it; when
  wired to a hub that exposes `isConnected()`, initial delivery waits until
  OpenCode connects (avoiding false pre-boot `undelivered: true` broadcasts),
  and each hub `connect` resets the retry backoff and tries at once. A
  delivery warning stays visible until the answer settles. `stop()`
  clears pending delivery timers, unsubscribes from the hub, and blocks
  post-stop delivery; graceful shutdown calls it. From the first
  failure until it lands the page carries `undelivered: true`, and the chat
  says the agent has not got the answer yet.
  `session.deleted` drops the session's pages. At most 500 pages are kept: an
  settled page with no delivery pending makes room for a new page, an open one is never
  evicted (`409`). `GET /api/openchamber/render/later` answers
  `{ revision, pages[] }` (`sessionID`, `callID`, `status` `open`,
  `answered`, `declined` or `ui-not-drawn`, `summary` and `data` when
  answered, `undelivered` while delivery fails); every change broadcasts `openchamber:render-later.updated`
  `{ revision, sessionID, pages[] }`, and the chat reads it through
  `packages/ui/src/sync/later-pages.ts` (`usePageAsk`).
  A stored `withdrawn` page travels as `declined` with `withdrawalReason`
  so older clients close the controls and show "Declined". A new status
  would make them reject the entire snapshot or event. Current clients
  show the withdrawal and reason. An older server that reads a newer data
  file skips withdrawn records rather than reopening them.
  Known limits: the OpenChamber server inside an isolated space refuses
  `answerLater` with `503`, as it refuses extension waits and `pr.watch`
  (`index.js` gives it no `laterPages`), because the host's chat reads later
  pages and sends answers to the host's server only. The VS Code
  extension does not read later pages, so it shows a later page without
  answer controls or the outcome from another client. The `answerLater`
  description tells agents both, so they ask in text there.
  `renderPageImageSources` lists the local images a page names by absolute
  path (in quotes or a CSS `url()`, PNG, JPEG, GIF or WebP), every one of them.
  The image grant route (`../markdown-image-grants/`) allows exactly those, and
  the chat reads them with the same rule. `fitRenderPageImages` checks the
  files and takes them in page order while they add up to at most
  `RENDER_PAGE_IMAGE_BUDGET_BYTES` (25 MB); the grant route serves a page by it.
  The action checks the page the same way before answering, so the agent hears
  what the user will see: when an image will not show, the result carries
  `images` (`shown`, `notShown` with each path and its reason, and `weightMB`
  against `budgetMB` when the budget cut it) and a note telling the agent to
  split the page or use smaller images. Local video paths in `video` and
  `source` tags also appear in `images.notShown`. A `srcdoc` page cannot load
  those files, so the note directs the agent to link them in Markdown.
  Videos receive no image grants and cost no image budget. Comments, JSON
  scripts and text fields are skipped. Executable scripts are read, because
  markup in their strings usually ends up on the page.
- `secret-request.js` runs `secret.request` for the `openchamber_secret`
  agent tool. The call waits in its own `createPageAnswers` instance, so the
  session shows as waiting for the user exactly like a page (pending list,
  `openchamber:page-waiting` with the label as title, "Input needed"), while
  a page's answer route can never reach a secret's wait. The chat answers
  through `POST /api/openchamber/secret/answer` with the value or
  `declined: true`. An answer that carries a typed value (`value`, or
  `values` with any entry, `carriesSecretValue`) is taken only from a window
  that reaches OpenChamber over HTTPS, through the relay or on this computer
  (`isSecureOrLocalConnection` in `../security/client-address.ts`, the rule
  Settings' saved secrets use). Anywhere else it is a `403
  insecure_connection`: nothing is written or handed to a command and the
  call keeps waiting, so a window that may send the value can still answer
  it. A decline, a run that only confirms saved secrets (`values: {}`) and a
  forget answer carry no value and are taken on any connection. The answer
  to a card of an isolated space is judged on the host, by the space
  dispatcher, before it reaches the server inside, which sees only loopback
  (`spaces/DOCUMENTATION.md`, *Route rules*).
  `GET /api/openchamber/secret/connection` answers `{ canSendValues }` for the
  asking window, so the card shows its note before anyone types. The route
  writes the value to
  `<data-dir>/secrets/<random>` (file `0600` created with `wx`, directory
  `0700`) and only then settles the wait with the path; when the call
  stopped waiting meanwhile, the file is removed and the answer is a `404`.
  A write that fails partway removes its file, and so does an answer that
  settles the wait just as the call is aborted. Like a page, the card does
  not wait when `hasUnreadChat` finds a message the user sent before it
  appeared; the call answers `{ answered: false, reason: 'chat-sent-earlier' }`.
  The value never enters the tool call, its result, OpenCode's store or the
  agent's context; the agent reads the file inside its own command, so the
  card says the agent's commands can read it. `createSecretFiles().sweep()`
  deletes files 24 hours after they were written, on server start and
  hourly. Answers `403` while `agentSecretToolEnabled` is `false`. The
  `secret/*` routes refuse a hub (`isHubRequest`); a hub's window answers a
  machine's card through `../machine-work/secret-answer.ts`, which seals the
  answer to this machine and calls the same `answer`, `fields` and
  `forgetSaved` here. `fields` names only run and forget cards, so that route
  asks `isWaiting` to tell a waiting `secret.request` from a settled call.
- `secret-run.js` runs `secret.run` (and `secret.forget`) for the same tool,
  through `createSecretRequests`, so one answer route and one wait registry
  serve both kinds of card. The call names a `program`, its `args`, a `reason`
  and 1 to 8 `inputs` (`env`, `label`, optional `placeholder`); a malformed
  call is a `400` before any card. Only a call the agent tool marks
  `secretRunAuthorized` runs (the secret tool's plugin, after OpenCode's shell
  permission for the command line, see `../agent-tool/DOCUMENTATION.md`);
  anything else is a `403`. Before it waits, the call reads the values the
  chat remembers; with none missing it runs at once and no card waits. While
  the card waits, `GET /api/openchamber/secret/fields` names the fields it
  asks for and the ones it reuses (names only; a `404` once it stopped
  waiting), and the card reads them there. The answer carries exactly the
  asked fields, each non-empty, plus the ones the user ticked to remember;
  the values pass the wait in memory, never through its data. The command
  runs once with `runCommand` from `../spaces/run-command.js`, without a
  shell, in the session's directory. It removes the inherited UI password
  and password file path before adding the approved values. It closes stdin
  and kills the process tree on Stop, a chat message
  or `timeoutMs` (default 2 minutes, at most 10), on every platform that
  module supports, Windows included. stdout and stderr are kept in a 1 MB
  window, every value is replaced by `[secret:NAME]`, and the last 32,000
  characters of each go back with the exit code and the env names still
  remembered. Remembered values live in memory only, per session and env
  name, for 10 minutes from submission; use does not extend them, a restart
  drops them, and `secret.forget` drops the session's.
  A value can also be saved for the project the session's directory belongs
  to, its worktrees included, or for all projects (`createSavedSecrets`,
  kept as the project's `secrets` or the `user` layer's `secrets` in
  `../environment/store.js`); the project's value wins over the one for all
  projects. Each field on the card picks one: this run only, this chat for
  10 minutes (`remember`), this project (`save`, offered only inside a
  configured project: `canSave`) or all projects (`saveGlobally`, offered
  whenever the store can be read: `canSaveGlobally`), and only for fields it
  asked the user to type; a field in both save lists goes to the project. A
  saved value never runs on its own: a call that
  uses one waits on the card, which lists it as `saved` with no field (the
  ones saved for all projects also in `savedGlobally`), and the user's Run
  confirms it. The answer names the saved values the card
  showed (`saved`) or gives a typed value for them, and one that does
  neither for any of them is refused with 409, so a card that never showed a
  saved value cannot run it. `fields` lists the saved names too, which a
  current card skips: an app older than saved secrets draws only `fields`,
  so it asks the user to type every value again instead of waiting on a card
  it cannot draw, and a typed value runs in place of the saved one, which
  stays saved. Nothing runs unconfirmed.
  `POST /api/openchamber/secret/forget-saved` removes one from where it was
  saved while the card waits and turns it into an asked field; the field leaves
  `savedValues` before the store is written, so a Run in that window asks for
  it, and forgetting a field already asked answers the current card. It
  removes the value only while the store still holds the one the card
  showed (`removeSecrets` checks inside the queued write): a replacement
  saved from another chat or Settings meanwhile answers 409 and stays, and
  the field stays asked, so the card never offers the stale value again. The
  result lists the saved env names in `saved`, and a value the store could
  not take in `notSaved`; the command runs either way.
  `secret.forget` with `saved: true` waits on a card that lists the names
  saved for the session's project and for all projects, each once (one in
  both places in `savedInBoth`), in the same `pending` slot with no field to
  type, marked `kind: 'forget'` so a row Forget on it is refused (400); the user's confirmation is an answer that names them all (the same
  409 check), and only those names leave the store, from both places in one
  write, and only while each still holds the value the card listed: a
  replacement saved meanwhile fails the call with 409 and nothing is removed,
  and a write that fails leaves both places as they were. Keep is a decline. With
  nothing saved it answers at once, and without a session directory it fails
  instead of reporting nothing saved. A saved value is read when the call
  starts and again after the user's click: one forgotten or changed while the
  card waited (another card, Settings) does not run, and the call reports
  `not-started` with a note to call again. Inside an isolated space the
  server runs without saved secrets (`savedSecrets: null` in `runtime.ts`):
  its store is the container's, which the host's Settings never list, so
  the card offers only this run and this chat, `secret.forget` with
  `saved: true` has nothing to forget, and the space's environment store
  refuses a `secrets` change from any route (`savesSecrets: false`).
  `secret.list` answers at once, with no card and no wait: the names saved
  for the session's project (`project`) and for all projects (`global`),
  sorted, never a value, read through the same `createSavedSecrets` store a
  `secret.run` uses, with a note telling the agent to reuse a listed name
  exactly as an `env`, since the card offers a saved value only on an exact
  match and still asks the user to confirm it. Inside an isolated space it
  answers both lists empty with a note that every value is asked on the card.
  A session outside every project gets only `global`, and one without a
  directory fails with `400` rather than reporting nothing saved. It answers
  `403` while `agentSecretToolEnabled` is `false`, like the other actions, and
  the tool is not offered then. It takes no `target`: a machine session's
  agent calls the server that started its OpenCode
  (`OPENCHAMBER_AGENT_TOOL_URL`), so it lists that machine's store. A name
  saved before the card had limits, which `secret.run` refuses as an env, is
  left out. It answers only through the agent tool (`AGENT_TOOL_ONLY_ACTIONS`
  in `routes.ts`), so neither a window nor a paired hub lists a computer's
  names on `/api/openchamber/control`. Every `secret.*` action takes its
  directory from the calling session (`sessionBound` in
  `../agent-tool/runtime.ts`), never from a `contextDirectory` the callback
  names.
- `routes.js` is the authenticated CLI HTTP adapter. It forwards one action,
  preserves service status and partial-result details, and propagates request
  cancellation. It also carries the chat's answer to a waiting page.
- `../agent-tool/runtime.js` is the managed-tool adapter. It wraps service
  results in the versioned native-tool envelope and uses a separate ephemeral
  loopback credential.
- `../openchamber-sessions/routes.js` and `../scheduled-tasks/service.js` own
  their domain operations and are composed into this service.

## Invariants

- `squad.*` uses the calling tool session only. The squad runtime resolves its
  directory from OpenCode and checks ownership before reading or mutating a
  squad. See `../pools/DOCUMENTATION.md` for the durable execution contract.
- A worker's `report.send` must match the calling session's workflow link
  and current fence. Control takes the squad id from that link and passes the
  message and call ids as one retry key. The queue checks the active claim
  again when writing. Ordinary `report.send` stays with `session-report.ts`.
- Before routing a tool call to another machine or starting an assignment,
  check the calling session. Squad workers have five Squad actions and the
  report tool. Their other work tools follow session permissions. Project
  actions run outside control and use the same check before dispatch.

- A directory whose OpenCode configuration runs untrusted code requires the
  user's approval in the app before the control service opens it. Agent-selected
  directories, including pull request checkouts, pass the same trust check.
- Hidden sessions are excluded from lists and active counts. Sessions in pinned
  worktrees cannot enter In work, under `../session-work/membership.js`.
- A scheduled task's thinking level belongs to its selected model. Replacing
  that model clears the previous level before any new level is applied.
- The OpenCode client receives the server origin because it adds `/api` itself;
  directory scope travels in `x-opencode-directory`. Message records carry user
  text in `text` and assistant text in `content`, without an `info`/`parts` wrapper.
- Session lists deduplicate ids and stop at a repeated cursor to bound malformed
  upstream pagination. Message reads send `order` only on the first page because
  OpenCode rejects it alongside a cursor; they stop at an empty page or repeated
  cursor and return gathered text oldest first. A bounded read stops once enough
  matching text messages are collected.
- Model search follows the picker's hidden, favorite and recent preferences.
  Family folding keeps every unranked candidate tied for the newest release,
  since distinct models can share a release date.
- Rendered content's character cap leaves room for multibyte text inside the
  callback's 1 MB JSON body. Answer limits reserve the reply for choices and
  values. The local-image budget bounds memory because the chat holds data URLs
  and the browser also holds decoded images.
- Local-image matching stays aligned with
  `packages/ui/src/components/chat/message/parts/renderPageImages.ts` because
  the rendered page cannot read files itself. Quoted paths allow spaces;
  unquoted CSS URLs end at whitespace or parentheses. Once a readable image
  exceeds the page budget, subsequent readable images are also omitted so the
  visible images remain a prefix. Unreadable files consume no budget.
- Later-page writes wait for a successful load, so a read failure cannot erase
  saved pages. A failed write undoes its memory change. Revisions increase across
  restarts and rollbacks because clients discard older updates. One invalid
  stored page is dropped without discarding valid pages.
- Secret redaction finds overlapping matches in the original output before
  replacing them, so one replacement cannot create a new partial match. The
  longest covering value names each hidden character. A byte-truncated output
  window also hides a leading secret suffix after skipping replacement characters
  from a split UTF-8 sequence. NUL values are refused because a process cannot
  receive them and a runtime error could quote them.
- Secret answer bodies are never logged or echoed. An unread user message
  prevents `secret.run` even when all values are remembered, since it can arrive
  during command approval. Remembered values are kept before execution so a
  failed command can be corrected without asking for them again.
- Screenshot result paths use forward slashes because Windows separators act
  as escapes in Markdown and commit messages. Stored tool envelopes accept
  JSON quoted once more by Code Mode, which can return the envelope as a string.
- `projects.list` offers registered projects and the server's Chats destination.
  `session.create` accepts its `openchamber:chats` id to create a separate managed
  chat directory. With no explicit scope, creation still uses the caller's directory.
  Later session actions use the returned directory, or their existing resolution
  by session id. The Chats id is a creation destination, not a registered project.
  Chats creation and directory-scoped send/fork do not infer a project or its defaults from Git,
  including when the configured Chats root is inside a registered checkout.
  They take the Chats defaults from Settings > Sessions in the project's place,
  then the global ones. Membership compares the canonical directory and root, so
  symlink aliases keep the same projectless behavior and the same Chats defaults.
- Chats creation belongs to the session service. It reuses the directory allocator
  in `../scheduled-tasks/chats-scope.js`, including the configured Chats root.
  Failed creation removes only an empty directory. Once OpenCode creates the
  session, a failed prompt keeps its directory. Chats cannot request a worktree.
- Session status and messages come from official directory-scoped OpenCode
  APIs. Message output includes only ordered `text` parts. What the user
  attached to a message travels as a synthetic message before it (a quote, a
  code comment, a lead digest reply, an answer to a reply block or a page:
  `openchamberContext`, `openchamberLeadAnswer`, `openchamberUiBlockAnswer`
  metadata or the `openchamber-page-answer` source), and the user's own words
  to a quote live only there, so those come back as `user` messages marked
  `attached: true`. A caller that wants what the user typed (an extension's
  Retry) skips the marked ones. Messages of one millisecond keep OpenCode's id
  order, so an attachment stays before its prompt. Other synthetic messages
  (notices, subagent reports) stay out.
- `session.status` and `session.messages` ask OpenCode's `session.get` first,
  because the active-session map names only running sessions: a session it
  does not name is idle or does not exist. An unknown id is a 404. A lookup
  that fails is a 503 with its own message, never a 404 or an idle status.
- A session status is `busy`, `idle`, or `waiting`: a running session with an
  open permission, form, secret card or page (`readPendingRequests`): every
  open permission waits for the user, since OpenCode settles Safety and Auto
  before a request exists. Each session answers for itself: a parent whose
  child waits stays `busy`. The pending list comes from this server's event
  stream, so a request opened before this server connected to OpenCode reads as
  `busy`. `session.list` with `withStatus` uses the same rule.
- A `waiting` status says what the session waits on in `waitingOn`
  (`waiting-on.js`), one entry per open request: `{ kind: 'page', title }` for
  a page or a secret card (its label), `{ kind: 'form', title, questions }`
  for a form, with one question per field the user sees (its description,
  else its title), and `{ kind: 'permission', action, resources }` for a
  pending permission. `session.status`,
  `session.messages` and `session.list` with `withStatus` all carry it. An
  `idle` or `busy` status stays `{ type }` alone, so a caller that reads only
  `type` sees no change.
- Wait (CLI only; the agent tool refuses it) never treats an initial idle
  response as completion after dispatch. It requires observed activity or a
  newly completed assistant message. A `waiting` session ends the wait at once
  with that status, because the user may never answer; the CLI then exits
  non-zero, so a script does not read it as finished.
- Timeout and cancellation are failures, never authoritative idle results.
- `returnResult` on create/send/fork hands the dispatched session's final
  answer back to the calling session (`options.contextSessionId`) through
  `../dispatch-results/`. It is checked before anything is created: it needs a
  calling session, a prompt, an injected `dispatchResults` (else 503), no
  `wait`, and a send may not target the caller itself. After the dispatch the
  result carries `resultDelivery`: `pending` with a note for the agent, or
  `not-scheduled` with the reason (the prompt never landed, or registering
  failed); the session keeps running either way, so neither is thrown.
  `result-returns.ts` retries failed registrations and passes the dispatch
  receipt to recovery. A follow-up to an owned worker registers automatically.
  `session-handoff.ts` prepares the session request and preserves the local
  assignment for provider recovery. It connects the replacement session to
  the same owner and directory. Both ordinary sends and sends that request
  delivery retain the owned session's authority from session metadata when
  the follow-up omits it.
- A lead calling `session.create` with `ownWork: true` supplies two nonempty
  strings: `outcome` describes what must be true and why, and `authority`
  names decisions the child can make. A missing field fails before routing
  or creating a worktree. The control service appends any nonblank `prompt`
  after the pair under `Context:` in the same message before choosing a machine.
  All three fields share the request size limit. Prompt
  delivery and reporting follow the usual path. The child also keeps
  `authority` in its instructions through compaction. Other callers can use
  this pair or keep their existing `prompt`. Goal Mode is independent.
  For squads, `handoff.ts` stores the requested outcome as `brief` because
  retries and discovery reports use the stored `outcome` for the verdict.
- `session.create` with `outcome` and `authority` implies `ownWork: true`.
  A prompt alone creates a user-facing session. `session.stop` interrupts
  only a direct child of the caller, leaving the session and any partial
  reply available. `session.create` with `ownWork: true` makes a session that is part of the
  calling agent's own work (an operator's child), not one the user asked for.
  It needs a calling session (400 without one) and applies to create only.
  On send or fork the 400 from a calling session tells the agent to pass
  `returnResult: true` with the prompt instead; a send to the calling
  session itself is told to omit both flags, since `returnResult` cannot
  deliver a session's result to itself. A direct call without a calling
  session gets the plain refusal, because `returnResult` would fail there too.
  The session service creates it with `metadata.openchamber` `{ kind:
  'operator-child', parentID: <caller>, authority? }`, session permission rules that
  deny the `question` and `openchamber_secret` tools (OpenCode drops a wholly
  denied tool from the model's list) and allow `openchamber_report`, which
  the managed config denies by default. Before any prompt, `create-session.ts`
  adds a synthetic message with `resume: false` and source
  `openchamber-operator-child`. The note tells the child that the user does
  not interact with it and to end every turn with `openchamber_report`. For a
  decision, the child puts the question in its plain-text answer and in a
  `needs-decision` report. With result delivery active, the report can wake
  the parent when the child's turn ends, and the parent can reply with
  `session.send`. Background assignments to owned sessions register results
  automatically, including follow-ups. A message to another session needs
  `returnResult: true` to request a reply. A failed note is logged and the session stays: the
  refusals below still tell the agent. `sessionParentId` (`../session-lineage.js`) reads
  the link, so the session is a subsession for In work, goals, assist,
  auto-accept lineage and `session.list`, and the UI nests it under the
  caller wherever it lives. `render.page` refuses `awaitAnswer` and
  `answerLater` in such a session with a 403 that points to the `needs-decision`
  report. It reads the session record per call; a failed read lets the page wait as
  before. The user takes a session over only from its sidebar menu or its
  worktree's (`packages/ui/src/sync/session-take-over.ts`): the link goes, the
  `question` rule goes and the session opens in In work. A fork of such a
  session is the user's from the start: both fork repairs (`fork-inheritance.js`
  here, `sessionForkInheritance.ts` in the UI) drop the link and the rule,
  which OpenCode copies into a fork. The metadata store's
  `onWritten` tells the lineage cache, which then reads the session again.
- `session.create` with `lead: true` starts the session as a lead, created
  with `metadata.openchamber.lead` in the same create call, and its answer
  carries `lead: true` (`../session-lead/DOCUMENTATION.md`). `lead` beside
  `ownWork` is a 400 (a lead is the user's to follow and talk to), and so is
  `lead: true` on any other action (only the user turns an existing session
  into a lead). `returnResult` and `goal` combine with it.
- `returnResult`, `wait`, `ownWork` and `lead` must be booleans when present. Both are compared
  with `=== true`, so a string `"true"` (the tool path forwards raw JSON, and a
  model or harness can stringify a boolean) would read as false: a dispatch
  whose result is never delivered, or a wait that returns at once. A
  non-boolean is rejected with a 400 before anything is created, the same way
  `schedule.toggle` requires its `disabled` boolean.
- Validation that protects side effects runs before session creation or
  dispatch. An explicitly requested model, agent, or variant is checked against
  the directory's own OpenCode agent and provider lists before any session,
  worktree, or goal is created, because `prompt_async` accepts an unusable
  selection and then fails only on the event stream. A create with a named
  concrete model returns 503 if the catalog is still empty or unreadable,
  checked in the session's own directory after setup. An empty source catalog
  does not stop a worktree or pull request checkout; when the new checkout's
  catalog stays empty, the 503 carries the `worktree-created` retry directory. See
  [OpenChamber sessions](../openchamber-sessions/DOCUMENTATION.md#why-an-absent-model-is-looked-up-again-before-it-is-refused).
- `promptDispatched` reports an observed dispatch, never an accepted request.
  After `prompt_async` the service confirms a new user message reached the
  session; when it does not, the result reports `promptDispatched: false` with
  `promptError` instead of claiming success.
- A landed `session.send` to a session that waits for the user says what the
  session waits on: the result carries `waitingOn`, the open requests the
  prompt does not end, and a `note` telling the agent the session's agent may
  not read the prompt until the user answers there. It never says the agent
  read it. OpenCode holds a steered prompt in the inbox until the running step
  ends, and a step that waits on a form, a permission or a page ends only with
  the user's answer. A page is the one request a prompt can end: the agent
  tool's prompt hook ends a page's wait for any prompt that is not an agent's
  (`isAgentPrompt`). So pages are listed only for a prompt sent from a session
  (`promptedBySessionId`) as a plain prompt; a slash command goes through
  OpenCode's command endpoint without that metadata and ends the page's wait
  like the user's message. Before the dispatch the service reads whether the
  session runs (`isRunning`); once the prompt has landed it lists the requests
  open at that moment. When that read fails, the prompt still goes out once,
  the failure is logged, and the result carries `waitingOnUnknown: true` and a
  `note` saying the waiting state could not be read, instead of a `waitingOn`
  list. It does so even when this server knows of no open request: its
  snapshot holds only requests it saw open, so an empty one rules nothing out.
  `session.create` and `session.fork` carry no `waitingOn`: their prompt goes
  to a new session, which has nothing open.
- Send and fork dispatches without an explicit model/agent/variant reuse the
  target session's last user-message selection before falling back to the
  configured defaults; only session creation resolves defaults directly.
- A dispatch that names a model but omits `variant` resolves its level in the
  same order as the composer: the agent pin and the project or Settings default
  for that model, then the profile's `lastUsedEfforts` entry, then Default. A
  send that names no model keeps the session's own selection, and a remembered
  level the model no longer lists is ignored.
- `session.create` with `worktree` and `existingBranch` checks out that branch in existing mode (`{ mode: 'existing', name, existingBranch, setUpstream }`) and refuses `branch` or `startRef` alongside it (`400`), matching `session.moveToWorktree`. A blank or non-string `existingBranch`, or one without `worktree`, is a `400` naming the field, and `session.send` or `session.fork` refuses it (`400`); `session.moveToWorktree` keeps its own handling. Resolving `existingBranch` on create never fetches: the session service checks the exact local branch ref, then the exact remote-tracking ref, and a branch that is neither is a `409` telling the caller to fetch it through a Git network operation and retry, before any worktree or session exists. A new-branch create normally fetches a remote `startRef`. Satellite starts use the locally available commit and refresh the satellite's refs independently.
- `session.create` with `pullRequest` passes the number, and `worktree` and
  `branch` as folder and local-branch names, to the session service, which
  creates the worktree through the injected `createChangeRequestWorktree`
  (the Git routes' contributor pipeline) before any session exists. A
  malformed number, or `startRef`/`existingBranch`/`setUpstream` beside it, is a 400; a
  server without that pipeline answers 501 and never makes a plain branch
  worktree instead; a provider or transfer refusal keeps its status and
  message, and no session is created.
- `session.moveToWorktree` moves a session into a new worktree of its
  repository and is the session service's `moveToWorktree`
  (`../openchamber-sessions/worktree-move.js`). The session defaults to the
  caller, the source directory to where that session lives (the global
  session list, else the call's directory), `worktree` names the folder and
  is required, `branch` and `startRef` are optional, and `existingBranch`
  checks out a branch that already exists in place of both. The worktree is made by
  the same `createWorktree` pipeline as `session.create`, waits for the same
  bootstrap, then the uncommitted changes of the files named in `carry`
  travel in one git stash applied by hash (nothing moves without it), and the
  session is moved last through OpenCode's
  `session.move`. A failed move restores the source from the stash and keeps
  the destination worktree to protect any files created there. The error names
  its exact path. If restoration fails, the error also names
  the stash for recovery. If only Drop fails, the error says that restoration
  succeeded and reports the Drop failure. A successful move reports a failed
  Drop in `stashNotDropped`.
  A 409 means the changes did not apply on the start ref.
- A new worktree from `session.create` (`worktree` or `pullRequest`) or
  `session.moveToWorktree` runs the project's setup commands, as one from the
  New worktree dialog does. The server resolves them itself
  (`../projects/worktree-setup.js`) from the registered project's merged setup
  (`readProjectSetup`), because no client is there to show the trust prompt:
  shared commands the user has not trusted are left out, the personal ones
  still run, and the result names the skipped ones in
  `untrustedSetupCommandsSkipped`. That is the dialog's answer when the user
  skips them. The project is the one a move's start folder follows (below),
  for a create too. A directory outside every registered project gets no
  setup. The commands run inside the bootstrap, so the session is created or
  moved only after they finished, whatever `setupWorktreeWait` says: an agent
  works in the folder at once. The 60-second bootstrap deadline covers git's
  part; once the bootstrap reports `git-ready`, the commands get three more
  minutes, so the agent's call returns in a few minutes at most. A command still running past
  that gets a 503 and no work starts in the worktree, so a command that never
  exits cannot hold every agent create and an agent never edits files a setup
  is still writing. A create answers `partialAction: worktree-created` with no
  session, as for any failed prerequisite below; the retry in that folder gets
  the same answer until the setup finishes. A move answers
  `partialAction: worktree-setup-running` with the worktree's `directory`, stops
  before stashing anything and leaves the session and its files where they
  were: a setup command could overwrite a carried file once the stash, the only
  other copy, is dropped. The same move again, from the same session with the
  same worktree input, moves into that worktree once its setup finished, while
  the folder is still a worktree of the repository. The mover keeps the
  worktrees it left this way in memory, so after a restart a retry makes a new
  one, as the first call would. A failed retry leaves that worktree in place,
  since another session may have entered it meanwhile. A move that goes ahead applies its `carry` files after
  the setup, so a carried dependency change needs the install run again. A
  failing command is logged and does not fail the bootstrap, as on every
  creation path. A move that fails after the worktree exists stops the setup
  commands (`cancelSetup` in `removeWorktree`), so a command that never exits
  cannot strand the worktree; the changes go back without waiting for that.
- A session created in a new worktree (`session.create` with `worktree` or
  `pullRequest`) or moved into one (`session.moveToWorktree`) starts in the same
  folder of that worktree as the project opens on in its repository: a project
  at `repo/ai` starts in `<worktree>/ai`, a project at the repository root
  starts at the worktree root (`../openchamber-sessions/worktree-start-directory.js`,
  the folder from `git rev-parse --show-prefix` through `resolveWorktreeTopLevel`).
  The result's `directory` is that folder and `worktree.path` stays the checkout
  root. When the checkout lacks the folder, it cannot be checked, or git cannot
  report the project's folder, the session starts at the worktree root and the
  result carries `startDirectoryFallback` (`missing`, `unverified` or `unknown`).
  The field is for API callers; the OpenChamber UI does not read it, because it
  resolves its own start folder and shows its own warning. `unknown` also covers a
  failed git read: `resolveWorktreeTopLevel` answers without a `prefix` then,
  which is never taken for "the project is at the repository root". For a move,
  the project is the registered project whose path contains the session's
  directory inside the same checkout (the longest one), so a session in
  `repo/ai/src` follows `repo/ai`. A session in another worktree, `<wtA>/ai/src`,
  lies in no project path; its folder in that checkout (`ai/src`) picks the
  longest registered project of the primary checkout whose folder holds it, so it
  also follows `repo/ai` when `repo` is registered too. A project around a
  worktree placed inside the repository folder (`repo/.worktrees/a`) does not
  count as containing it. The UI applies the same rule
  (`projectPathForCheckoutFolder`). A requested agent or model is validated in the
  directory the request names, the project's own folder, as before: a new worktree
  does not exist yet, and its start folder mirrors that one. Git work (carrying
  changes, removal) stays on the worktree root.
- Default agents resolve from the owning project, or for a chat from the Chats
  defaults, before global settings and
  OpenCode defaults. Directory-based requests identify the project before
  creating a worktree; existing linked worktrees resolve through Git's primary
  worktree root. Send/fork fallback uses that same owner. Configured model IDs
  and effort preferences survive missing catalog entries rather than silently
  dispatching with a different model.
- A create with a prompt resolves its selection in the target directory before
  creating an OpenCode session. Each discovery read takes two steps with a
  10-second request deadline each: the model list first, then the agent list
  and config in parallel (`../openchamber-sessions/selection-inputs.js`). The
  agent list of a folder whose OpenCode location is not running yet (a new chat
  or worktree, a project first used since start, one idle for an hour) is only
  complete once that location's plugins have activated, and the model read is
  what waits for them. When the plugins did not activate within OpenCode's
  limit, a selection that still needs a default produces 503 with OpenCode's
  reason, even if some agents and the config arrived: the list may be partial.
  A failed agent or config read, an empty agent list, or a configured agent
  absent from the list produce 503 too, and so does an explicitly requested
  agent missing from a list read after activation failed. No fallback model is
  dispatched from those snapshots. Validating an explicit model, agent or
  level reads discovery too, so it also waits for the plugins of a cold
  location, up to OpenCode's limit. A missing saved default agent is named in the error with a
  hint to update the default or pass an explicit agent; it never silently picks
  another agent. An explicit agent that needs only a model does not require the
  saved default agent to exist. Model precedence stays unchanged.
  Send and fork reuse the session selection before requesting defaults.
- Worktree-dependent operations await the tracked bootstrap promises, including
  setup, with the deadlines above, then check the final status once. Git-ready
  alone is insufficient. Creating in an existing checkout subdirectory checks
  bootstrap at the checkout root while retaining the session's requested folder.
  If a create prerequisite fails after making a worktree (plugins that did not
  activate, a missing default agent, setup still running), the error carries
  `partialAction: worktree-created` and `directory`, with no session ID. The
  caller can retry that directory without a `worktree` parameter.
  The CLI prints the retained directory and a retry command preserving the
  prompt and selection options without creating another worktree.
  An empty-session create stores any requested model and variant on the
  OpenCode session, so a later send can reuse them. A variant without a model
  resolves the model first; a create with no selection leaves defaults unset.
  The stored model is the catalog id of the session directory's checkout, so a
  model named by its upstream id, or one a new worktree does not offer, never
  lands as an unusable selection; when the catalog cannot be read, the create
  fails as not ready instead of pinning an unverified model. A malformed model reference is rejected, and
  Auto needs a prompt to select a model; both are refused for an empty session
  before any worktree is created.
- Usage errors name the missing or conflicting input so CLI and agent-tool
  callers can correct an invalid request without an upfront usage manual.
- Explicit `projectId` or `directory` scope takes precedence over the managed
  tool's current-session directory fallback; the fallback never creates a
  conflicting second scope. Session reads (`session.list`, `session.status`,
  `session.messages`) resolve `projectId` through the session service's
  `resolveDirectory`, the lookup create/send/fork use: an unknown project is a
  404 and a missing project folder a 400, never a read of the current or every
  directory. An action that names a session ID resolves its directory by
  reading that session by ID (unscoped) first: a moved session can leave a
  stale copy under the directory the call came from, which the global list can
  return first. The list is the fallback. Every `session.*` action refuses
  `projectId` and `directory` together with a 400, so neither silently wins.
- One failed directory status lookup produces `unknown` for only that
  directory and does not erase other session results.
- `session.list` returns top-level sessions newest first (no parent by
  `sessionParentId`: OpenCode's, a workflow agent's or an ownWork link);
  `children` adds subagents and those. Each session is
  trimmed to `id`, `title`, `directory`, `updated`, `archived`, `parentID`,
  `agent`, `model`, `outcome` (plus the In work fields and `status` below):
  the raw OpenCode record averaged about 1,100 characters on real sessions,
  a session in work about 1,750, with tokens, cost, permissions and every
  metadata namespace; the trimmed one about 300. The chat's tool row reads
  `directory` and falls back to `location.directory` for calls stored before. While In work is on
  (`sessionWorkEnabled`), every session carries `inWork` and
  `doneSuggested`, by the sidebar block's rule
  (`../session-work/membership.js`: top level, not archived, not a Chat,
  `work.state` open; the hint while it is newer than `time.idle`, and never
  while the done hint is off in `sessionDoneHintEnabled`). Filters:
  `inWork`, `busy` (in OpenCode's active map, so busy or waiting) and `query`
  (every word in the title, case-insensitive, matched here because OpenCode's
  `search` is SQLite `LIKE`, case-sensitive outside ASCII). Filters keep
  the caller's scope unless `allProjects: true` is requested. The default
  page has 10 matches. Pass `cursor` with the same filters for the next
  page. Internally a filtered read asks for pages
  of 200. `inWork` while In work is off is a 409, and a failed active-map read
  under `busy` is a 503, never an empty list. `busy` stops paging once it saw
  every running session.
- `session.markDone` and `session.track` write the record the app's Done and
  Track write (`userStatePatch` in `../session-work/state.js`) through the
  injected `updateSessionMetadata`, the session metadata store's queued
  write that broadcasts the change, so every window updates. The session
  defaults to the caller and is read first (unknown is a 404). Track refuses
  a session that can never be in work (400), an archived one and, unless
  `sessionWorkIncludesPinned` is on, a pinned one (409); Done
  takes any session, as the app's button does. Both are a 409 while In work
  is off and a 503 on a server without the store.
- Destructive session/worktree deletion and project-path registration are not
  part of the action contract.
- `session.send` to an archived top-level session restores it, with its
  archived subsessions, once OpenCode accepts the prompt, as a send from the
  composer does: the user follows that session and would otherwise find it
  only in the archive. A send from the owner to its archived `ownWork` child
  restores just that child and registers result delivery again, unless
  `wait: true` was supplied. The dispatch's pre-send
  idle record is the baseline for a new registration. A failed restore is
  logged and leaves the send standing. For an archived child on another machine
  that reports back, its machine reads before the send that the session was
  archived and registers delivery again (`remote-children.ts`). When the parent
  itself archived it, the hub does this for a week
  (`../nodes/DOCUMENTATION.md`, *The registry*).
- `session.create`, `session.send` and `session.fork` called from a session
  pass that session as `promptedBySessionId` (except a send to the caller
  itself). The session service records it on the prompt's message as
  `metadata.openchamber.promptedBy { sessionID, title }`, and the transcript
  links back to the sender under that message. The title is read when the
  prompt goes out; a failed read records the id alone. A slash-command
  prompt goes through `session.command`, which takes no metadata, so it
  carries no link.
- `work.name` names the task the session (default: the calling one) works on
  (`../openchamber-sessions/work-naming.js`, wired through the `workNaming`
  dependency; without it the action answers 503). In a linked worktree it sets
  the branch description (`setWorktreeTaskTitle` in `../git`). It never changes
  a session title or its metadata. In the main checkout or a plain folder it
  answers `named: false`: those tasks use their session titles and need no naming.
  Inside an isolated space the call persists an agent proposal and publishes it
  on that server's control stream. The host owns the displayed space title;
  see `../spaces/DOCUMENTATION.md`, "Task titles". A copied user title inside
  makes the call answer `named: false` with that title.
  A name
  the user gave stays: the call changes nothing and answers `named: false`
  with the current name. When to call it is in the session context, next to
  the linking guidance (`WORK_NAME_GUIDANCE`). Both that guidance and the
  action's description ask for the name in the language of the user's latest
  message, the rule generated session titles follow; agents that work in
  English otherwise named a Ukrainian user's tasks in English. Branch names
  stay in English. While the worktree's branch is
  OpenChamber's unpushed placeholder (`readRenameableGeneratedBranch`), the
  call also requires `branch` and renames it (`renameGeneratedWorktreeBranch`),
  answering `branch` and `branchRenamed: true`; without `branch` it fails with
  400, says how to call it, and names nothing. Any other branch, and the main
  checkout, is not renamed: a `branch` passed there answers
  `branchRenamed: false` with a note, so the agent does not take the call for
  a rename.

  Moving a session into a new worktree carries its current title to the branch
  description as agent-owned. Existing `metadata.openchamber.workTitle` with
  `by: 'user'` makes the carried title user-owned. Explicit creation titles and
  UI renames still record that marker; no metadata migration runs.
- `wait.list`, `wait.start` and `wait.stop` are the agent's one way to wait,
  only for the calling session: on alarms, timers, scripts and what an extension's
  service follows (`../extension-waits/DOCUMENTATION.md`), and on a pull
  request (`../pr-watch/DOCUMENTATION.md`). `wait.start` takes `source`
  (`alarm`, `timer`, `script`, `pr` or `<extension>/<wait>`) and `args`.
  `alarm` takes `{when, note?}` with one condition or an array for the first
  match. `waitId` replaces an existing wait only after the new one starts.
  `pr` reads `args.url`,
  or `url` beside it, and is handed to `prWatch`, which keeps its own store.
  `wait.list` merges both stores, `pr` listed after the timer while `prWatch`
  offers it (never inside a space). A pull request's `waitId` is its address,
  every other one is `wait_…`, so `wait.stop` routes by the id and
  `all: true` stops both kinds.
- `pr.watch` and `pr.unwatch` are the same pull request wait under its older
  names. They stay for the CLI and for transcripts that call them, and are off
  the agent's tool (`agentExposed: false`): an agent that saw two ways to wait
  looked only in `wait.list`, found no pull request there and decided it could
  not wait on one.
- `session.link` records a code change under review or an issue on a session
  (`../openchamber-sessions/session-link.js`), defaulting to the calling
  session. When to link is not in the action's description but at the head of
  the tool description and in the session context
  (`../session-knowledge/DOCUMENTATION.md`): what the work is about, never one
  mentioned in passing. It sends one service-neutral record (`url`, `title`, `kind`
  `change` or `issue`, optional `identifier`) and nothing is looked up, so any
  tracker works. The URL decides what is stored: a github.com pull or issue
  address becomes the GitHub entry (kind from the path, live state as for any
  link), an item link a registered tracker's `matchUrl` claims a tracker
  entry (`{ id: '<provider>:<IDENTIFIER>', kind, provider, identifier }`;
  Linear's id stays `linear:ENG-12` and its kind stays `linear` while the
  `/api/linear` alias exists, so older bundled UIs keep showing and keeping
  it; other trackers are `kind: 'tracker'`, see
  `../trackers/DOCUMENTATION.md`), anything else an `external` entry shown by identifier.
  A github.com discussion is such an external entry, identified `#N` unless the
  agent named it, under the id the UI writes when one is attached
  (`link:<origin>/<owner>/<repo>/discussions/<N>`), and newer UIs read it as a
  discussion by its address.
  A change request or issue address that a source-control provider's
  `urls.thread` names (GitLab's `/-/merge_requests/N` shape on any host) is
  keyed by the thread, so linking it again from a tab like `/diffs` or with a
  query refreshes the one entry. A missing field or a non-http(s) URL is a 400
  and nothing is written.
- `session.unlink` removes a link from a session, defaulting to the calling
  session, whoever made the link. The agent names it the way it linked it: the
  control tool's `url` or `identifier` input (also read beside the action), or
  the same complete `link` it linked with; the tool schema requires `title` and
  `kind` in `link`, so a bare identifier goes in `identifier`. A url removes
  every entry that linking the address would key the same (a `/files` or `/diffs` tab names its thread) or that is
  stored under the same address; an identifier matches an entry's
  `identifier`, its id, or a github.com entry's `#N`, in any case. The removal is
  the Work Status unlink's own transform (`buildLinkedIssuesPatch` in
  `../openchamber-sessions/session-linked-issues.js`), decided inside the
  session's metadata write turn. No match is a 404 that lists the session's
  links; an identifier that names more than one is a 409 that removes nothing
  and asks for the url.
- `file.open` shows a file in the user's viewer. `file-open.js` resolves a
  relative path against the session directory (an explicit `directory` wins),
  refuses a relative path with no directory at all, checks the target is an
  existing file, then hands `{ path, directory, sessionId }` to the injected
  `emit`, which `index.js` writes to every UI control stream as
  `openchamber:file-open-request`. Nothing comes back: opening a tab does not
  fail quietly on a client, so the count of clients reached is the signal, and
  zero is a 503, never a claimed success. Paths outside the workspace are
  allowed on purpose: screenshots and recordings often land in a temp
  directory, and the viewer already reads such files.
- `browser.capture` writes its image on the server, into
  `.openchamber/screenshots/` under the scoped project directory, and returns
  the project-relative path rather than the image bytes. The client that took
  the picture may be on a different machine than the repository, and a path is
  what an answer, a commit, or a review can use; base64 in a tool result cannot
  be any of those. The agent's label is reduced to a filename fragment, never
  used as a path. The result also states how to present the image, because chat
  renders the image paths written in a finished answer below that message —
  saving the file is not what shows it to anyone.
- `browser.close` removes a browser tab the calling session opened, and is
  refused for any other tab, including the user's own tab an action without
  `tabId` might otherwise fall back to (`../browser-control/DOCUMENTATION.md`).
  Closing is panel state, so the client that owns the tab performs it through a
  registered closer, not the page view; the server only validates `tabId` and
  forwards the action like the rest.

## Decisions

### Why control input fields keep their unchecked types

`contracts.ts` names the raw fields used by the converted actions. Each action
keeps its existing validation before reading a narrower value. Knowledge links
and plan-session inputs pass unchanged to project context, which owns their
validation. Image envelopes retain the inferred schema's optional, unknown
`data`; consumers narrow that field before reading image paths.

### Why error fields stay optional and unknown

Thrown values can be errors, plain objects, functions or primitives. Error
normalization boxes a non-null value for property reads and keeps the original
numeric coercion, inherited properties and short-circuit order. Copying details
onto the error does not validate them. Only an actual `Error` supplies the
normalized message; other thrown values retain the caller's fallback.

### Why action resolution trusts the adapter's text normalization

The managed-tool adapter passes the result of `asNonEmptyString` for both the
requested action and tool name. Resolution accepts those strings or null.
The tool map is an ordinary object, so a lookup can also reach inherited
properties.

### Why agent capabilities have separate tools

Distinct intents have their own descriptions and inputs so models can choose
between them. Turning a capability off removes its complete schema and guidance;
image generation spends money on another model, notifications interrupt the user,
and terminal reads can expose secrets. The workflow-answer tool is denied by
default and allowed only in workflow sessions whose prompts request a schema
answer, so unrelated sessions never carry its declaration. Memory reads use the
title index already in the session; listing serves a missing or stale index.

### Why bare actions resolve inside the calling tool

Models omit namespaces already implied by a tool's name, while verbs such as
`delete` belong to several capabilities. Resolution uses the calling tool's
allowlist, accepts a globally unique bare name when the tool is unknown, and
lists the applicable actions on failure so another call needs no guessing.

### Why embedded helpers stay self-contained

The agent plugin embeds `secretRunCommand`, `secretRunCommandLine` and
`isAgentPrompt` with `toString()`, so imports or closed-over helpers cannot
resolve there. Command validation precedes permission requests and bounds the
whole line because a shell script can occupy one argument. The displayed line
escapes invisible and directional characters so approval describes what runs.

### Why service form answers are completed like the chat's answers

OpenCode supplies no defaults and rejects inactive fields, so service answers
use the same defaults and conditions as `formCardState.ts`. An untouched boolean
is false, and an unanswered dependency matches neither `eq` nor `neq`. External
fields bypass conditions so the service can answer a link only the user can open.

Supplied values pass through unchanged, including values outside OpenCode's
declared form-answer union. `FormValues` therefore keeps unchecked values;
OpenCode owns the refusal. The own-property check on supplied answers stays
because names such as `constructor` also exist on an ordinary object's prototype.

### Why the control client keeps raw form answers

`service.ts` forwards `completeFormAnswer` to `OpenCode.session.form.reply`.
`opencode-client.d.ts` describes this dependency's raw form transport: the
published client serializes `answer` directly with `JSON.stringify`, without
validating its values. Its method contract therefore accepts `FormValues`;
OpenCode still owns rejection. The remaining client methods retain the
published types.

### Why image inspection accepts a missing directory

`render-page.ts` passes the original directory to `inspectLocalImage`. Its
options and path-resolver contract include null and undefined because those
values reach Node's resolver, which throws before reading an image. The action
catches that rejection as an unreadable image. An empty directory resolves
against the working directory and can show the same image, so replacing a
missing directory with an empty string changes behavior.

### Why control inputs stay unchecked across neighbouring parsers

Task naming and link creation validate their own raw inputs with Zod. Their
parameter types accept unknown values, including the control route's unchecked
fields. Unlinking boxes a non-null target for property reads, preserving
primitive and inherited properties without claiming a validated link.

The result-delivery validator returns the service and parent id it checked.
Browser dispatch receives the available router from its caller. Both preserve
the original validation order without repeating availability checks.

### Why route input stays unchecked

`routes.ts` uses the shared Express contract and derives its service and
later-page dependencies from their owning factories. Request fields remain
unknown until the existing string and non-array object checks pass. Reading
the envelope boxes non-null values so primitive bodies and inherited properties
keep JavaScript's property-access behavior. Answer bodies and context directories
pass unchanged to the service, which owns their validation.

### Why later pages retain the stored schema's nullable answer

The file schema permits a message id alongside a null answer. Such a page still
fails delivery with a `TypeError` when its answer is read; it is not silently
dropped or marked delivered. Live answers retain `readPageAnswer`'s inferred
shape, including unchecked data, while stored answers follow the file schema.

### Why secret files reset permissions and remove failed writes

`mkdir` applies its mode only when it creates a directory, so the secret store
also calls `chmod`. A `wx` write creates the file before writing its contents;
a failed write removes that file because it can already contain secret bytes.

Secret-run submissions stay in a mutable cell while the wait callback completes.
Every remembered name comes from the validated submission and has a retained
value before it enters a lease. Indexed redaction buffers are initialized in
full; their typed reads retain the zero value at every occupied position.

### Why a chat message dismisses open forms before dispatch

OpenCode holds a prompt until its form settles, which otherwise leaves the
message behind a form the user has left. The service reads open forms from
OpenCode because its local pending map is empty after a restart, and sends
extension form and permission actions to the session's own directory because
another instance can acknowledge them without answering anything.

### Why image generation validates before the provider call

An invalid relative output path is refused before the provider bills an image.
Optional generation settings are sent only when supplied so the model's defaults
apply; a five-minute deadline bounds a stuck provider. Numeric strings and a
single bare source path remain accepted because callers can serialize those
inputs that way. Generated filenames use local time so they match the user's
clock, and model parsing preserves slashes inside the model id.

### Why browser validation and timeouts belong in the service

Invalid calls return correctable usage errors before waking a renderer or waiting
for a round trip. Navigation and upload get a longer budget than quick actions;
navigation's budget exceeds the client's own wait so a slow page can be
distinguished from an unreachable browser. Upload scope comes from the calling
session, and provider context comes from the plugin, so model-supplied directories
cannot widen those boundaries.

### Why plan saves warn about a missing steps checklist

The panel derives progress from a plan's `## Steps` checklist, so the save result
warns while the agent can still add one. Omitted plan links and dependencies stay
undefined through the control layer so the storage runtime preserves their
existing values and owns their validation.

### Why time-only patches require an unambiguous schedule

A once task has one time and a single-time weekly task has one slot to replace.
Daily and cron selectors already encode their time, and a multi-time weekly
task does not identify which slot a standalone `time` should change. Rejecting
those patches lets callers provide an explicit replacement without silently
dropping slots or ignoring the requested time.

### Why a background message waits behind a page and does not end it

A dispatched session's result, a pull request or extension wait's wake, a
workflow report, a restart resume, another agent's `session.send`, a run of
OpenCode's own scheduler or a prompt queued for after the turn can arrive
while a page or a secret card waits. OpenCode keeps it
in the session's inbox until the waiting call returns, and the agent reads it at
the next step, right after the user's answer. The alternative, ending the wait
so the agent reads the message at once and asks again, loses the question the
user was reading, and the result told the agent the user had written. A
queued prompt would not even follow the result: OpenCode delivers it only
after the turn. A message the user writes in the chat still ends the wait, as
does an undelivered prompt the user moves (back) to steer, and `hasUnreadChat` counts only
the user's steered messages. A prompt counts as an agent's when its metadata names a sending session in
`openchamber.promptedBy.sessionID`, as `session.send` writes it, or carries the `schedule: { id }` marker of OpenCode's
scheduler (`isAgentPrompt` in `render-page.js`); the sender is not checked,
since this decides what the agent reads and grants nothing. Any other prompt
counts as the user's, because a person typing in the TUI or calling the API is
the user too. An agent's `session.send` of a slash command is the known gap:
it reaches OpenCode's command endpoint without that metadata (see
`../agent-tool/DOCUMENTATION.md`). The chat keeps a
background synthetic message out of the transcript while the wait lasts (`holdPendingSynthetic` in `packages/ui`, read
through `SyntheticMessage.pending`): drawn as a new turn, it took the question
out of the chat. The sending agent learns it from its result: a send that waits
behind a page lists it in `waitingOn`, so the agent sends the user to the page
instead of reporting its prompt as delivered.

### Why a send reads the running state before its prompt and the requests after it

Whether the session runs is read before the dispatch: read after, the
prompt's own turn makes an idle session that still lists a request from a
stopped turn read as running, and the result would send the user to a
question nobody asks anymore. A session that was idle starts a new turn with
the prompt, so a request that turn opens never held the prompt and is left
out. The dispatch can take seconds (selection checks, a knowledge sync, Auto
routing), so the list itself is read once the prompt has landed: a request
the user answered meanwhile is gone, and one that opened meanwhile, before
OpenCode took the prompt, holds it like an older one. The list says what the
session waits on now, not which request a given prompt sits behind.

### Why a released page keeps its request open

In one OpenCode no call outlives its turn, so `releaseAnswerWaits` finds
nothing there. It exists for a second OpenCode on the same database. An
`opencode` CLI command, an agent's shell included, can start
`opencode serve --service`. At start it takes over every turn with an open
execution claim, also one alive in the OpenCode this server runs, and it
inherits the callback URL and token through the shell's environment. Its page
call reaches this server, but a chat message goes to this server's OpenCode,
whose prompt hook has no such call. That turn runs and ends, and the page stayed
listed until the server restarted: the question mark in the sidebar, background
messages held out of the chat. Aborting the request cleared that too, but the
other OpenCode's turn then woke up and answered the same message, so the chat
had two replies and, with a real model, two agents in one session. The release
takes the page off the list and leaves that call parked until its request
ends: that OpenCode exits, this server restarts, or the user stops a turn in
the session (`abortSession`).

### Why a page that does not wait still waits for the chat to draw it

Without `awaitAnswer` the call answered `shown: true` before anything parsed the program, so a program naming an undefined component read as success while the chat showed its source (#8965). The server cannot parse it, since `lang-core` stays out of this package (`packages/ui/src/components/chat/uiBlocks/DOCUMENTATION.md`, *Why the server gets generated text and not the catalog*), so the result waits for the frame that draws the page. That frame reports drawn only once its block stands mounted without throwing and the extension catalog is in, and reports the parser errors otherwise. Answering `shown` when nobody reported was rejected: it is the same false success for a closed chat, a slow one or the VS Code extension, which cannot report. Waiting pages already had this path, and later, shared and html pages keep theirs.

### Why a later page is its own store and not a wait that outlives its call

A page kept in `createPageAnswers` would count as a pending request: the
session would read as waiting, the sidebar would show its question mark, and
the chat holds background messages out of the transcript while a page waits
(`holdPendingSynthetic`), for as long as the user takes. Its turn's end, a chat
message and Stop all end waits on purpose. A later page asks nothing of the
turn, so it lives beside the waits, saved on disk because the user may answer
after a restart.

### Why a later answer steers into a running turn

`../extension-waits` and `../pr-watch` deliver only into an idle session,
because the agent did not ask for their news at that moment. A later answer
is the reply to a question the agent asked; it goes out at once, and the agent
reads it at its next step or as a new turn. The delivery keeps their other
rules: an id saved before the first attempt, 200 on idempotent retry, 409 reconciled and rotated once on persistent conflict, 404 as the end.

### Why secret.run keeps secret.request beside it

`secret.run` delivers a value to one process and returns redacted output, so
the agent's later commands, and a program's verbose or error output, never see
it. It cannot serve a program that reads a secret from a file (a key file, a
kubeconfig, a client certificate), so `secret.request` stays for those. A
proposal to replace the file mode outright (#6086) was declined for that
reason.

### Why remembering a value is the user's tick, not the agent's flag

Reusing a password across a script's retries saves typing, but a value kept in
memory is one more place it lives. The agent asking for reuse would decide
that for the user, and a one-time code would be kept on the agent's word. The
card offers the choice per field instead, off by default; the agent only learns
which env names are remembered from the result.

### Why a saved value waits for a click and a remembered one does not

A remembered value lives 10 minutes in one chat, the time to fix and rerun a
script the user just watched. A saved value outlives the chat and reaches
every session in the project, and OpenCode's shell permission alone can pass
on an allow rule the user set long before. If a saved value ran on its own, a
prompt-injected agent in any later session could send it out through
`secret.run` without the user seeing a thing, so each run that uses one shows
the card, and the user's click on Run is the approval. Saving it in the project's environment store reuses
that file's guarantees (mode 0600, values never answered by a route) and its
project lookup, so a worktree finds what the primary checkout saved. The store
keeps it apart from the variables, which Git, the terminal and project actions
receive. A value for all projects is one click away for an agent in any
project, a cloned repository the user does not know among them, so the card
says where each saved value comes from, and the user chooses that scope per
field, never by default.

### What the click does not protect

The click guards the `secret.run` path only, and two others stay open to an
agent whose shell runs as the user. The value sits in plaintext in
`environment.json`, which the user's own processes can read, as they can the
project's variables. And the agent's shell inherits
`OPENCHAMBER_AGENT_TOOL_URL` and `OPENCHAMBER_AGENT_TOOL_TOKEN`: it can start
its own `secret.run`, which draws no card in the chat, and on a server without
a UI password answer that call over HTTP. Saved secrets accept both, as a
known limit. An OS keychain was considered and closes neither on its own:
DPAPI and Credential Manager on Windows, and an unlocked Secret Service
collection on Linux, hand any process of the same user the value without a
prompt; on macOS a keychain item prompts other apps, but "Always Allow" lifts
that for good, and a prompt on every read needs native Security framework
code (`SecAccessControl` with user presence) in the signed desktop app, which
the web server, the VS Code extension and a headless server do not have.

### Why secret.forget asks before it drops saved values

The tool tells the agent to call `secret.forget` when the work is done. Had it
also dropped the saved values, every finished task would erase what the user
chose to keep. It touches them only with `saved: true`, and even then the user
confirms on a card: the tool's description is a prompt, and an agent that
misreads it, or a prompt-injected one, must not erase values the user cannot
recover.

### Why the card reads its fields from the server and not from the call

Which fields a run still needs depends on what the chat remembers, which only
the server knows, and every client must draw the same card. The first build
passed them to the plugin as NDJSON progress frames into the call's progress
metadata; OpenCode publishes that only to clients connected at that moment and
keeps none of it in the stored call, so a reload or a second device showed no
fields while the call waited. The card now asks the server once the wait is
announced (`openchamber:page-waiting`), which every client hears or reads from
the host's pending snapshot. The values a run uses are read when it starts, so
a remembered value that expires while the user fills another field is still
used.

### Why work.name leaves session titles alone

Session titles belong to OpenCode or the user. A metadata ownership marker
cannot distinguish a generated title from a user rename made in another
client or an older release, so `work.name` has no session-title write path.

### Why session.unlink names a link by url or identifier and not by entry id

The agent knows the address and label it linked, while the stored id depends
on how the server keyed it (`acme/app#7`, `linear:ENG-12`,
`link:<thread address>`) and on who linked it. Matching what the agent can name
lets it remove links the user or the UI made too. An identifier such as `#7`
can name links in two repositories, so an ambiguous one removes nothing and
the url decides.

### Why selection is checked before creating a session

The target directory's agent snapshot determines its model bindings. Missing
discovery cannot establish the default choice. Checking it once before creation
lets the caller retry a known directory without polling, sending a prompt with
an unintended model, or accumulating empty sessions.

### Why selection reads the models before the agents, and does not poll

OpenCode 2.3 builds the agent registry from plugins, the built-in agents
included, and starts them when a location is first used. `agent.list` answers
from the registry at once, so a parallel read on a new location got an empty
list, while `model.list` waits up to 5 seconds for the plugins. Reading the
models first makes that wait OpenCode's own activation barrier: one read gives
the real agent list in every folder. It replaced a worktree-only loop that
re-read every half second for up to 15 seconds, which guessed at readiness
from an empty list, left new chats and evicted folders failing, and hid the
real reason when activation failed. The order is a workaround for this server
selection path only; it costs a second round trip before the agent read. When
`agent.list` itself waits for activation upstream, read the three in parallel
again.

### Why only ownWork nests a dispatched session, and by metadata

A dispatched session the user asked for is their own conversation, such as a
PR a triage session splits off for a separate discussion. It stays a root,
with the link on the prompt that started it, where it says who sent which
message. An older build nested every dispatched session under the caller
(`metadata.openchamber.originSessionID`): that hid the user's conversations
under one chevron, reshuffled them when the caller was archived, and made
`work.name` in each rename the caller. So nesting is now the agent's explicit
claim, `ownWork`, for a worker it runs and collects itself; overnight an
operator starts a dozen of them, and as roots they crowded the user's own
sessions and In work. The link is OpenChamber metadata, as for workflow
agents, and never OpenCode's `parentID`: OpenCode wakes a `parentID` parent
with a subagent report (`<background-result kind="subagent">`) after every round, while an operator decides when
it reads its workers (`returnResult`, `session.messages`).

### Why a machine's session is created through the control route and owned by the hub's record

On another machine the hub uses that machine's own `session.create` for worktree setup and model selection. The machine accepts `remoteOwner` and `requireSlot` only from an authenticated hub and takes the hub identity from its client record. `remote-children.ts` gives the session an owner and operator rules only for `ownWork`. Result registration precedes the initial prompt. A failed dispatch clears the pending start, unregisters delivery, removes the pending ownership note, and restores ordinary permissions. For an owned child that started silently, `session.send` can register delivery from the pre-prompt idle record. That request must name the existing owner and come from its hub.

The hub side of the same actions (`target`, `machines.list`, session actions by id of a machine's session) is `../nodes/machine-work.ts`, injected as `machineWork`; `models.search` lives in `model-search.ts` so `service.ts` stays within its size.

### Why Chats uses an explicit destination id

The existing `openchamber:chats` id lets agents choose from `projects.list`
without changing the current-directory default or treating a reserved word as
a filesystem path. Chats remains outside the registered project list on disk.

### Why schedule create and update check the named model against the catalog

A dead model id otherwise saves successfully and fails only when the task
fires. Validation runs before storage using the scheduled-task service's scope
resolution and `existing-session.js` target validation. Worktree and Chats
catalogs can differ from the caller's catalog.

An empty catalog stands down under the same rule as session selection checks.
Only a newly named model is checked, so tasks with removed models remain
editable and disableable. The matcher accepts the catalog `id` and upstream
`modelID`, which can differ for display overrides. Catalog read failures still
fail the action. Partial catalogs retain the same risk as session selection
validation.

This check covers the control actions only. Agent and variant validation,
the UI editor, loop-file validation and changes to target-session pinning
remain outside this fix for #5950.

### Why usage.read leaves out the account

Codex reports the email it is signed in with (`accountLabel`), which the page
shows next to the provider name. An agent needs the windows and resets, and
its result goes to the session's model provider, which may be another company
than the one the account is at, so `usage.read` drops the field.

### Why usage.read reads fresh and does not reuse a recent result

The tool returns what Settings → Usage would show if the user opened it now,
and the page itself caches nothing on the server: a load or a refresh runs the
readers again. A short server-side cache would spare providers when an agent
calls the tool in a loop, but it would add a freshness rule the page does not
have, and the issue left that choice to the maintainer. The tool description
asks agents to read once per decision instead.

### Why a failed provider list asks every provider and is not an error

The page treats a list it could not read as "ask every provider", because a
provider can hold a credential OpenCode does not report (Claude reads Claude
Code's own credentials). Answering an error there would hide usage the page
still shows; answering an empty list would read as "nothing configured". The
fallback keeps the page's behavior and says why in `listError`.

### Why the terminal tool is read-only and refused on the control route

Everything the terminal panel does passes through one PTY that a person is
attached to: a keystroke from an agent would land in the middle of what the
user is typing, and `stop` would end a process they are waiting on. Reading is
the part that answers a question without taking anything over, so `terminal.*`
is only list and read.

The read goes through the runtime's own accessor instead of a new HTTP route
because an output-returning route is reachable by any client that holds the
session cookie, on every runtime. `POST /api/openchamber/control` is such a
route: it shares the action set with the agent tool, so it refuses
`terminal.*` at its own boundary (`routes.js`) and only the managed callback,
which authenticates each OpenCode child with its own token, reaches the read.
The setting decides whether agents may read terminals; it never opens an HTTP
read.

The read copies the sanitized replay buffer `attach` already sends rather than
the raw PTY stream, and returns it as plain text: the replay keeps colours,
titles and cursor controls for the panel to redraw, which a model would read as
noise. It lives in memory, so the copy cannot block the PTY or move
`lastActivity`.

### Why actions.run waits on the action's address and not on a readiness field

An action already names the address the menu opens, or prints it when it
starts, and the browser panel already waits on that address until it stops
answering like a server that is still starting. A separate "ready when" field
would ask the user to type the same address a second time. Without the wait,
agents polled the address themselves with their shell, read the 404 a proxy
such as portless answers before the app registers as the app being broken, and
set out to fix it.

The rule runs on the server and mirrors the browser panel's, so the agent and
the panel agree on when the stack is up. The server does not import UI
sources (`terminalPreview.ts` also pulls in the browser's fetch), so `action-readiness.js` keeps its
own copy of the address and answer rules; a change to either UI rule goes to
both. An app whose working root answers 404 is the case the rule cannot tell
apart from a starting one: it ends at the limit with the status it saw.

### Why a quoted image path may hold the other quote characters

A page names a local image in a quoted string: an `src` attribute, a CSS
`url("...")`, or a string in its script. The rule used to stop at every quote
character, so a Windows folder named `chef's` made the whole path unreadable and
the page showed no image, not even the "not shown" note. It now stops only at
the quote that opened the string, which a character class cannot express: the
body tests each character against `\1`. The chat's copy in
`packages/ui/src/components/chat/message/parts/renderPageImages.ts` carries the
same rule, because the grant route allows exactly the paths the chat reads
(#6806).

### Why session.messages clamps the native page

A bounded read asks OpenCode for `Math.min(MESSAGE_PAGE_LIMIT, Math.max(100, limit * 4))` records. The floor of 100 still brings a short history back in one page, and the cap stays inside the page OpenCode accepts. The cursor walk collects the rest until that many text messages are in hand, and the caller still receives the requested total. A single request of `limit * 4` was rejected: OpenCode refuses a message page outside 1..`MESSAGE_PAGE_LIMIT`, so 51 becomes 204 and 200 becomes 800. Lowering the caller's limit to 50 was rejected too, because the returned total must stay the requested one. Only the native page argument is capped. `all: true` still asks for `MESSAGE_PAGE_LIMIT` and sends no `order` on the first page.
