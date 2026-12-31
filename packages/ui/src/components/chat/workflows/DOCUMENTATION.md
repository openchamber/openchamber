# Workflow cards and panel

## Ownership

Shared chat approval cards and the desktop/web Workflows context panel. The
server owns run state and report delivery in `packages/web/server/lib/workflows`.

## Invariants

- Every awaiting-approval run of the session, and every run with an open
  question, is reachable in chat, including runs whose proposing tool result
  has not arrived or is outside loaded history and runs started from a saved
  workflow where no Workflows panel exists (VS Code), which have no
  tool call. Needs you opens the session on that card.
- A run started from the Workflows panel is answered in the panel on web and
  desktop: its question gets no chat card there. Needs you, the session's
  question badge, the page toast, a notification click (`openchamber:open-session`)
  and a push link (`workflowRun`) open the session and the panel on the run
  (`revealPanelQuestion`, `openWorkflowRunFromLink`); the work-status row
  already opens it.
- A loaded proposing call renders its own card. The transcript footer renders
  only pending runs without that call, keyed by run ID. Other sessions' runs
  never appear there. Once the call arrives, its inline card replaces the footer card.
- Footer deduplication overlays the same nonempty live part arrays for the same
  tail messages as `TimelineRowContent`. The active message's snapshot pauses
  part updates during streaming; reading only that snapshot duplicates cards.
- A run card reads its state from the server's run, never from the proposing
  call, so it is current after a reload and on every device.
- An agent's row shows where it runs beside its title. The same place wording
  as a dispatched result distinguishes an Auto choice from an explicit one.
- The panel offers both approve and decline while waiting. Both actions use the
  chat card's action hook and server routes, with both buttons held during a request.
- An action never sets a run's state locally. Buttons hold for the run whose
  action is in flight, the new state arrives as an event, and a refusal shows
  the server's reason.
- The panel (`WorkflowsPanel.tsx`) is one list and one content area. The list
  (`WorkflowsNavigator.tsx`, grouping and search in `lib/workflows/navigation.ts`)
  holds runs that wait on the user (an approval or an open question), runs at
  work, saved workflows, and history grouped by workflow (`savedName`, else the
  run's name), newest group first, five runs per group until "Show N more".
  Search matches every word of the query against what the compact run summary
  holds plus the owning session's title; it reads no run file. From 680px wide
  the list stays beside the content and can be hidden; narrower (and on a
  phone) the list is a screen of its own and the content has a back arrow. In
  the wide panel the list is resizable (200 to 480px, 256 by default,
  remembered in `workflowsSidebarWidth`, double-click resets) through
  `components/ui/ResizableSidebarColumn.tsx`, the same column the Git view's
  sidebar uses: the drag writes the width straight to the column and stores it
  once on release, so dragging re-renders nothing. The
  panel keeps only "wide or not" in state (`useWidthAtLeast`), entering wide at
  680px and leaving it below 640px, so a resize re-renders the panel once when
  it crosses the line instead of on every pixel, and a width near the line does
  not flip the layout back and forth.
- A run opens on Progress while it works and on Result once it completed. A
  failed run opens on Progress with its failed agent open. Revealing a run
  from a link or a notification selects it, leaves the saved page or the form,
  and shows Progress when it has an open question.
- There is no Log view. Progress shows the phase and the script's newest log
  line while the run works; the Script view lists the whole log (the last 200
  lines) beside the args. The script itself is highlighted line by line with a
  line-number gutter and wraps long lines (`ScriptLines`), so the panel never
  scrolls sideways and a wrapped line keeps its number beside its first row.
- Run detail (script, args, log, result, and whether the saved file it came
  from is the same, changed or gone) is read when Result or Script shows, or as
  soon as the run is not open, and again when the run's state or end changes.
  Switching runs never shows another run's detail or failure.
- A run without args reports `{}`. The script view shows exactly that as "No
  arguments" and lists any other value, arrays as chips, booleans as yes/no.
- The result (`WorkflowStructuredResult.tsx`, shapes in
  `lib/workflows/resultModel.ts`) draws a return value by its shape: prose as
  markdown folded past 600 characters, a list of like records as a table whose
  short fields are columns (up to five) and whose other fields open under the
  row, string columns with a few repeated values as badges, and short fields of
  a record as one block of facts. A tally above the table, one compact line
  per column, appears only for a badge column with at least two different
  values (one value for every row tells nothing) and only when the script did
  not already return the same counts as a record of numbers beside the table.
  An empty list or record is a fact with a dash, not a heading of its own. Empty strings and nulls count as no value: they make no
  column, badge, tally or fact. A badge is plain text, drawn in the state colour
  only for words that state an outcome (merged, failed, needs ...). No tinted
  pill, so a column of 400 labels stays as quiet as the rest of the app, and no
  dot: a coloured dot reads as work in progress, and a result is finished. On the narrow panel a table is a card
  per row: an arrow beside the title opens the longer fields, and the other
  short fields sit under it as an aligned label-value list, one line each, in
  one text size, a value too long for the card cut with its full text on hover. Nested records
  read as groups: a top-level key that holds more sections is a heading with a
  divider, and each section under it names its path (`sol / code · 5`), so a
  table never loses which group it belongs to. The renderer cannot know what a
  key means (a model, a stage); only the script does. There is no raw
  JSON view: "Copy JSON" in the run's menu copies the value as JSON for
  whoever needs it, so the result keeps the full width.
- While a run works in the wide panel, Progress has a second column
  (`WorkflowLiveColumn.tsx`): a card per working agent with what it does now
  and its last calls, or the agent the user picked with its recent steps, the
  end of what it wrote, its answer and prompt. Once the run ends the column
  goes and rows open in place again. In the narrow panel each working agent's
  row has that line under it. All of it reads the agent's session from the
  agent directory's store, falling back to the run directory for a local agent.
  OpenCode streams into that store without the session being
  open (`workflowAgentTrail.ts`, `SubagentActivityText`); opening one agent
  loads its session's messages once.
- Running a saved workflow belongs to the session on screen, or to a new
  session the panel opens when none is open. A workflow that declares
  `meta.args` asks for them in a form first (`WorkflowRunDialog.tsx`, field
  rules in `lib/workflows/args.ts`); the server checks them again and its
  refusal shows in the form.
- Run again is offered for every finished run that cannot resume (and in the
  run's menu for one that can). It runs the saved file as it is now, else the
  run's own script, with the run's args or the ones the form changed; the
  dialog says which version runs and where the report goes. The new run keeps
  the old run's owner: its session, or no session for a run that started on
  its own.
- A saved workflow has a page (`SavedWorkflowPage.tsx`): description, Run,
  "Change with an agent", when it starts on its own (`SavedWorkflowsView.tsx`:
  the switch, each trigger with its next fire, the last fire, the webhook),
  its runs with a failed-only filter, and its file, phases and declared args.
  Turning a switch on asks first, because it lets the workflow run unasked;
  the server records the approval, and the page reads the list again after
  each switch, when a triggered run appears or changes state, and every
  minute while it is open.
- New workflow (`NewWorkflowForm.tsx`, brief in `lib/workflows/newWorkflow.ts`)
  takes what the workflow should do, when it runs and which agent and model
  writes it, then opens a new session in the project root with the user's
  words as the visible message and the brief as a hidden part. The agent
  writes, checks and saves the workflow; the panel lists it once the saved
  list reads it. The same form, opened from a saved page, asks an agent to
  change that file.
- Nothing of the panel renders while it is not on screen. The context panel
  mounts its body only while the zone is open or its close is still animating
  (`useOpenUntilSettled`), although the closing zone keeps the workflows tab as
  its active tab; the phone drawer mounts the Workflows tab only while the
  drawer is visible, that tab is chosen and no full-screen page covers it (on
  iPad, while the panel is placed and not displaced). Unmounting drops every store
  subscription with it: the live agent lines, the duration clocks and the
  agent session reads. Measured with twelve agents working, the hidden panel
  rendered about 125 workflow components every seven seconds before this
  (closed panel, phone drawer on another tab or closed) and none after. The
  selected run, the open screen with an unsent New workflow draft, and the
  session of an agent writing a workflow live in the panel store
  (`lib/workflows/panel.ts`), so reopening shows the same place and the list
  still refreshes when that agent finishes.
- The panel's rail entry and phone tab show in every project where the
  feature exists, also with the tool off (`selectWorkflowsSurfaceAvailable`).
  With the tool off the panel explains workflows and turns the tool on; with
  no runs and no saved workflows it explains them and offers New workflow and
  three examples that fill the form.
- A workflow with a webhook trigger shows, next to its switch, who can write
  what its agents read (`SavedWorkflowWebhook.tsx`), and once turned on its
  relay address, its direct path, its secret (hidden until shown; a field to
  paste it for services that make their own), New address and secret,
  Register on GitHub for a GitHub trigger, and the last 20 deliveries. The
  secret reaches this view only through the saved-workflows route of the
  server it belongs to.
- A run a trigger started belongs to no session (`parentSessionId: null`). The
  runs store groups such runs under the key `''` (`runGroupOf`), the list names
  how each started (schedule, event, webhook), and the run view offers no "Open
  session" for them. Their open questions show in Needs you as a row of the
  run (`lib/workflows/triggered.ts`, read in `../../overview/OverviewView.tsx`):
  Needs you otherwise lists sessions, so the row comes from the runs of every
  project, loaded once and kept current by run events, and opening it opens a
  new-session draft in the run's folder with the Workflows panel on the run.
  A question push links to `/?workflowRun=<id>&workflowDir=<folder>`, which
  the router opens the same way (`openTriggeredRunFromLink`); on a cold start
  it waits up to 10 seconds for the workflows setting to arrive. On a phone
  the same link, a native push tap included, opens the Workflows tab of the
  right drawer on the run. The run's agents
  link to the run, not a session (`parentKind: 'run'`); the sidebar leaves
  them out (`isSessionlessWorkflowAgent`) and the run's agents view opens them.
- A deleted run leaves the panel as soon as the delete succeeds. The server
  event removes it too, and the local removal only avoids waiting for it.
- A running, waiting or awaiting run is stopped or declined before it can be
  deleted; the run's menu hides delete while it is open.
- A run's open questions show in its chat card and above its agents in the
  panel, each with its choices, a note and a send button. The question body
  renders as markdown, so tables and emphasis written by the script show
  formatted, and its single newlines stay line breaks. Each question block
  carries `data-waiting-page` with the id the question waits under in Needs
  you, so opening it from there scrolls to it. Sending holds the form until the
  server takes the answer; the run's next event removes the block.
- A phase lists its steps and questions beside its agents, by start time. A
  phase of steps and questions only counts those in the phase strip, so a
  phase whose question was answered never reads as not started.
- A card waiting for approval shows each phase's models and agent count as far
  as the server could read them from the script (`plan` in the run summary,
  `script-plan.ts`). Agents whose phase could not be read sit under Other
  agents. The numbers leave once the run starts and real agents replace them.
- A card waiting for approval has a button that says whether the script is a
  saved workflow or was written for this run, and opens the panel on the
  Script tab. VS Code has no panel, so the card there shows it as plain text.
  A run view that mounts again while the run still waits returns to that tab.
- Resume shows only for a run the server can resume (`resumable` in the run
  summary; without it, from an older server, only a failed or stopped run), including a finished run with failed agents: a version 1 run, made by
  an earlier OpenChamber, offers none. Switching to a run's own
  session selects that run first, because the panel remembers a run per session.
- Spend columns appear only when measured: sessions gone leave no numbers, and
  a provider on a subscription reports a cost of zero that is not shown as a price.
- An open agent's detail reads again when the agent's state changes, so a
  finished answer replaces the no-answer placeholder.
- A workflow answer nests as inset tiles one step above the container holding
  it, never as a card inside a card.
- Run and agent states use one icon and label in the chat card and the
  work-status panel, and agent icons match the Subagents rows.
- An agent whose session waits on a permission or a question shows that
  state in place of its timer, read from the blocking-requests index that also
  holds every machine's requests, and its row and live card open its session,
  where the dock answers it. Opening an agent's session closes the mobile
  drawer. A local agent's session belongs to the run's directory.
- An agent row shows the model the run asked for, else the latest assistant
  message that names a model, then the session record.
- The panel exists on web and desktop, and on phones (hosted and native) as a
  Workflows tab of the right drawer, shown when the project has runs or saved
  workflows, with the same content and actions. Opening a run there
  (`openWorkflowRunInPanel`) opens that tab; `MobileWorkspacePanel` gives the
  panel its own header row for the toolbar. A native push for a run without
  a session carries the sealed link `openchamber://workflow-run/<id>?dir=`. VS Code has no Workflows context panel or injected workflow
  tool. Where workflows are unavailable or turned off, a card renders that
  notice and reads no run.

## Decisions

### Why each run keeps its own pending action

`useWorkflowRunAction` maps a run to the action asked of it and not answered
yet. With one shared value, acting on a second run cleared the progress of the
first, and the buttons could not tell which of them was pressed.

### Why agent models watch one session and ignore context measurements

The latest reply can name a fallback model before it reports usage. Watching
only the agent's session in its own directory avoids updates from other stores;
the result is cached for the lifetime of its message array. When that store
appears or is removed, the subscription changes immediately and React is
notified in a microtask, since another component may create a store during render.

### Why pending approvals also read the session's runs

Tool results and workflow events arrive independently, and loaded chat history
can omit the proposing call. Reading only completed tool results can leave a
pending run visible solely in the panel. The footer fills that gap from the
authoritative session run list without duplicating calls already in the transcript.

Operator approvals follow active operator links breadth first. The hierarchy
index can rule out a childless root, but a move puts a child first in its new
bucket while the active list keeps its position. Group that list once in its
own order, then walk only the reachable branches. Each child still loads its
own runs, including ones not yet present in the workflow store.

### Why the header drops labels in steps

The header row clips its overflow and does not scroll. The view strip keeps
its width, so the row overflows instead of the strip sliding under the buttons
that follow it. Overflow sets one of three steps in `index.css`: the view
labels go first and keep their icons, then the action's label, then the run's
name, which keeps its state icon. Every label shows while there is room, so
choosing a view changes no widths. The narrow panel shows the views as icons
from the start.

### Why the list is a screen and not a menu

The run picker was a dropdown. With dozens of runs named after the same
workflow it filled up, and saved workflows, triggers and delete sat at its
bottom after a long scroll. The list now groups history per workflow and keeps
saved workflows in view, so it needs the room of a sidebar or a screen.

### Why live activity reads the directory store and not a server feed

The run summary has no live activity, and a server feed would duplicate events
the client already receives: OpenCode streams every agent session's parts into
its directory's store. Each line is a leaf subscription whose selector
returns a string and remembers its inputs (the agent's message list and newest
step), so streamed text in other sessions costs a reference compare per
flush. Measured with twelve agents working (two runs of six) in the wide panel,
see the module's measurement note in `lib/workflows/DOCUMENTATION.md`.

### Why a finished phase folds during a run

A running run folds a finished phase by default, which keeps the work in
progress in view. A click expands that phase.

### Why the list reads the global session list

A project's runs can belong to sessions in other worktrees, which the project
session list may not carry. The global list supplies their titles, for the
list's lines and for search.
