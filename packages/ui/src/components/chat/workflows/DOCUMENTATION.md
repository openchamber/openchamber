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
- The panel offers both approve and decline while waiting. Both actions use the
  chat card's action hook and server routes, with both buttons held during a request.
- An action never sets a run's state locally. Buttons hold for the run whose
  action is in flight, the new state arrives as an event, and a refusal shows
  the server's reason.
- Run detail, its failed read, and the log refresh wait are kept per run.
  Switching runs never shows another run's detail or failure, and only the same
  run's reads are throttled. A running run's log reads again at most once per
  `LOG_REFRESH_MS`, driven by its newest log line.
- A run without args reports `{}`. The script view hides exactly that and shows
  any other value.
- Running a saved workflow belongs to the session on screen, or to a new
  session the panel opens when none is open.
- The saved view (`SavedWorkflowsView.tsx`) lists the project's saved
  workflows with their triggers, the next fire of each schedule, the last fire
  and its reason, and a switch per workflow with triggers. It shows instead
  of a run when the project has none, and from the run picker's "Saved
  workflows and triggers"; picking another run closes it. Turning a switch on
  asks first, because it lets the workflow run unasked; the server records the
  approval, and the view reads the list again after each switch, when a
  triggered run appears or changes state, and every minute while it is open.
- A workflow with a webhook trigger shows, next to its switch, who can write
  what its agents read (`SavedWorkflowWebhook.tsx`), and once turned on its
  relay address, its direct path, its secret (hidden until shown; a field to
  paste it for services that make their own), New address and secret,
  Register on GitHub for a GitHub trigger, and the last 20 deliveries. The
  secret reaches this view only through the saved-workflows route of the
  server it belongs to.
- A run a trigger started belongs to no session (`parentSessionId: null`). The
  runs store groups such runs under the key `''` (`runGroupOf`), the run picker
  lists them under "Started on their own", and the run view offers no "Open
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
  deleted; the picker hides delete while one is open.
- A run's open questions show in its chat card and above its agents in the
  panel, each with its choices, a note and a send button. Each question block
  carries `data-waiting-page` with the id the question waits under in Needs
  you, so opening it from there scrolls to it. Sending holds the form until the
  server takes the answer; the run's next event removes the block.
- A phase lists its steps and questions beside its agents, by start time. A
  phase of steps and questions only counts those in the phase strip, so a
  phase whose question was answered never reads as not started.
- Resume shows only for a run the server can resume: a version 1 run, made by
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
- The panel exists on web and desktop, and on phones (hosted and native) as a
  Workflows tab of the right drawer, shown when the project has runs or saved
  workflows, with the same content and actions. Opening a run there
  (`openWorkflowRunInPanel`) opens that tab; `MobileWorkflowsPanel` gives the
  panel its own header row for the toolbar. A native push for a run without
  a session carries the sealed link `openchamber://workflow-run/<id>?dir=`. VS Code has no Workflows context panel or injected workflow
  tool. Where workflows are unavailable or turned off, a card renders that
  notice and reads no run.

## Decisions

### Why pending approvals also read the session's runs

Tool results and workflow events arrive independently, and loaded chat history
can omit the proposing call. Reading only completed tool results can leave a
pending run visible solely in the panel. The footer fills that gap from the
authoritative session run list without duplicating calls already in the transcript.

### Why the header drops labels in steps

The header row clips its overflow and does not scroll. The view strip keeps
its width, so the row overflows instead of the strip sliding under the buttons
that follow it. Overflow sets one of three steps in `index.css`: the view
labels go first and keep their icons, then the action's label, then the run's
name, which keeps its state icon and chevron. Every label shows while there is
room, so choosing a view changes no widths.

### Why a finished phase folds during a run

A running run folds a finished phase by default, which keeps the work in
progress in view. A click expands that phase.

### Why the run picker reads the global session list

A project's runs can belong to sessions in other worktrees, which the project
session list may not carry. The global list supplies their titles.
