# Work-status panel

A column inside the chat frame beside the transcript. It reports the state of the current session, its branch, its quotas and its
subagents.

## Ownership

This module owns work-status readouts, section composition and the shared row
controls used by the desktop card and phone Status tab. Stores and sync modules
own data fetching and reconciliation; Work status owns its column width.

## Invariants

- The Checks dot owns its blinking subscription, so its clock redraws only the
  dot rather than the section.
- Loaded-skill rows include disabled installed skills, because a skill loaded
  before being disabled must still open. Their history subscription watches parts
  because a skill call can finish after its message arrives.
- Installed skills resolve loaded-skill files by id, then name. The tool-reported
  folder supplies a file before the installed list arrives; built-ins and entries
  without a file open in Settings.
- Session knowledge reads its server summary independently of the notes panel.
  OpenChamber metadata, source content and memory invalidate it; whole-session
  updates would refetch it on every step without changing its contents.
- Linked-item summaries stay associated with their list index, because the same
  repository thread can be linked from different instances. The session's links
  stay observed even when its sidebar row is absent.
- Context-source headings prioritize attached threads and pinned knowledge over
  ambient counts, because these identify the session's chosen material. MCP
  counts include only connected servers, which contribute context.
- Linked rows use kind icons so agent-created links without avatars remain
  distinguishable as issues or change requests. Identifiers and states keep their
  space while titles truncate.
- On the phone, opening a skill in Files switches drawer tabs without closing the
  drawer. Copy and unlink controls have separate touch targets so a missed copy
  cannot unlink an item.
- Pinned-message selectors retain only pinned text. Selecting the entire parts
  map would redraw on every stream update and retain evicted transcript parts
  through render closures. They return the text as written; its readable form is
  made outside the selector, so a stream update never parses a pinned block again.
- Repository readouts use the Git tab's selected nested repository while
  navigation stays keyed to the project root. Project ownership uses the shared
  worktree-aware resolver because worktrees can sit beside their project.
- Changed-file rows remain hidden through bootstrap and the first successful
  status refresh afterward, because the shared cache can hold setup-file changes
  that the initial reset removes.
- Cost formatting keeps 4 decimal places for budget comparisons and drops trailing
  zeros. Recursive cost walks guard against cycles in parent links, and the own
  cost is derived from total minus child costs so the displayed split adds up.
- With session cost alerts on, the cost next to the context percentage turns
  yellow at the warning amount and red at the critical one, over the same
  rollup the breakdown tooltip shows. It is colored apart from the percentage
  because spend and context fill are separate signals. Settings keep the
  warning amount below the critical one (`lib/settings/DOCUMENTATION.md`).
- The cost rollup walks the same tree as the cost alerts (`readSessionCostTree`
  in `sync/session-event-router.ts`, over `sync/session-cost-tree.ts`): the
  global list's active children with the spend still deferred for each record,
  so a subagent in a folder no directory store holds counts in both, plus the
  children only a mounted directory store holds while the global list lacks
  them, so a subagent the list has not loaded counts in both too. The
  directory-only part reads a per-folder index that a usage update reuses
  (same ids and parents in the same order), so another session's spend never
  rebuilds an index over every mounted session.
- A total is shown only when every session under it has a known cost. A child
  the server's index lists and the window has not loaded, and a record restored
  from the saved session list (it carries no cost), make the total unknown
  (`computeRollup`): the readouts then show no cost, as for a session with
  no spend, until the child window has read those children
  (`sync/DOCUMENTATION.md`, *Child sessions on demand*). A subagent row whose
  own subtree is unknown shows no cost either. Summing the unread children as
  zero showed a session at a fraction of its spend with nothing to tell it
  from the real total.
- Context fill stays neutral below its warning band, because green denotes
  completion. A subagent cost split appears only when subagents exist, when it
  explains spend beyond the displayed session.
- Context fill uses the server-reported total for the latest round trip.
  Breakdown counters accumulate across round trips in a multi-step turn, so
  summing them overstates the current window.
- Row values keep their width while labels truncate, so long names cannot hide
  the reading. The panel is 300 px whatever the text size, so the Context row,
  whose label is a fixed word, moves its value to a second line when both do not
  fit, and a section title keeps up to 60% of its heading while the summary
  truncates. Authored names and titles use automatic direction, branches and
  paths use left-to-right direction, and translated labels follow the interface.
  Numeric values retain their own direction in RTL layouts.
- Row actions sit above a stretched, explicitly named row button. Nested buttons
  are invalid, and a control press must not also navigate the row. Disabled
  controls use a wrapper to keep their tooltip reachable despite row pointer
  filtering.
- Dense rows indicate interactivity through text rather than hover fills, which
  resemble selection at this density. Card headings do the same: the title and
  its chevron brighten together, and expanding only turns the chevron. Tooltips open above rows so they leave
  subsequent rows and their actions visible.
- A nonzero context meter has a visible dot-sized minimum fill and keeps vertical
  room around its text. Its explanatory captions align with the meter and icon
  edge, because label-column indentation makes them look detached from the bar.
- Task ordering preserves the agent's order within each state rank and retains
  completed tasks as a session record. Active work leads because it answers what
  is happening now.
- Confirmed absence of quota providers creates no ongoing refresh demand after
  discovery. Credential changes invalidate that absence.
- Whole-session token totals remain unavailable when counters are stripped from
  a persisted snapshot or contain only zeros, until live usage arrives.
- Telemetry unions overlapping tool intervals before subtracting tool time, so
  parallel tools cannot subtract the same time twice. TTFT excludes creation
  stamps copied onto parts, because they are not observed first-output times.
  Trailing plumbing records do not move a turn's conversation boundary. Positive
  waits below 50ms remain distinguishable from zero when formatting seconds.
- Quota aliases match providers for display, not account identities. A Claude
  Code home or Codex CLI login can belong to a different account from the one
  selected in OpenCode.
- A compact usage summary prefers the provider's cap rows. When OpenRouter
  reports a monthly total and no cap, the total is the summary, so monthly
  spending cannot displace a lifetime or monthly cap. When the total is unknown
  because one counter is unreadable, a readable counter is the summary under its
  own label; the total is never replaced by a guess. Other providers keep the
  generic shortest-window rule even when a window is named `monthly_total`.
- Built-in section ids stay stable because saved order and visibility use them.
  Hidden-state checks test membership of available sections because stale ids
  from removed sections can inflate a count.
- On leads outside VS Code, Subagents adds squads to the same list, count and
  fold. Squad progress uses Overview's reads and formatter. The header opens
  Overview and each squad opens its tasks. Workflows keeps its own section.
- Subagent permission requests remain visible in the work-status section because
  the parent transcript has no representation of those child blockers.
- Presence reports clear on section unmount, so an absent section cannot keep the
  card visible. Hidden retained cards are inert so keyboard focus cannot reach
  invisible controls.
- Overlay dismissal listeners run only while visible and ignore the header
  toggle, which closes the overlay itself. Otherwise a press can be swallowed or
  close and immediately reopen it.
- The column clips its scroll shadows and hides the scrollbar, which would
  consume trailing-value space. The overlay stays outside flex flow so it
  cannot push the transcript.

## Decisions

### Why the monthly total is found by its window key and not by row order

The Usage page shows the monthly total and its category rows beside a cap, so a
compact summary has extra spend rows to ignore. The selector finds the total by
its `monthly_total` window key and treats a row with a share or a value label as
a cap, so a monthly or lifetime cap wins even when the total has the same
duration. Following the provider's insertion order would let a category row
become the summary.

### Why guest meters jump and not glide

Guest meters apply each sample immediately and slide a full-width rounded fill
inside a clipped track. Animating every polled sample keeps the GPU drawing
between reads, while the clipped fill preserves its rounded end without a glide.

### Why charts keep chronological direction and not interface direction

Guest charts run from older samples on the left to newer samples on the right in
every locale. Their own hover labels retain the chart's time and value context,
so a row tooltip attaches to the label when a chart occupies the middle.

### Why unknown guest icons stay absent and not use a substitute

An unknown icon has no reliable visual meaning in the host. The row keeps its
label without introducing a replacement glyph.

### Why glass uses an inner layer and not the shadowed card

The overlay separates its glass layer from the card's shadow because combining
them makes Chromium extend the backdrop-filter layer by the shadow blur and paint
a grey band past the edge. The glass and edge fade independently while the outer
overlay keeps full opacity.

## Structure

Every readout is a **labelled row**: icon, name, trailing value. A number
without a name is unreadable at a glance, which is what an unlabelled stream of
values degenerates into.

Rows are grouped into **sections**, one component each, composed in order by
`WorkStatusPanel`. On desktop each section is a card (`WorkStatusCard`): a
flat `oc-tile` one tone step above the chat background, its caption a muted word inside
the card's top line with no icon, cards parted by 8px. The gap is a
`:not(:first-child)` CSS rule rather than a prop, because every section renders
conditionally; passing "am I first?" down would mean each one tracking what the
sections above it decided to render. The phone keeps its captions above toned
cards (`WorkStatusTouchContext`).

Session and Project carry no caption on desktop: their rows name themselves
(the project, the branch, Context). When they stand next to each other in the
saved order, `WorkStatusSectionList` hands `mergedAt` to
`WorkStatusPrimaryGroup`, which draws them as one card at the first of the two
places, Project rows first and Context last.

A card eases into its new height when the user folds or unfolds something in
it, the same height motion an open dropdown uses
(`useSettledHeightMorphRef`), and rows it reveals fade in on the same
spring (`oc-status-reveal`). Content that arrives on its own, such as figures
loading after the panel opens or a subagent finishing, lands in place: a panel
that springs on open reads as unsettled.

Switching sessions changes a card once. While the new session's own sources
are still on their way (pinned knowledge, the image count), Context sources
keeps the height and presence it had, rows that arrive early clipped to it
(`useHeldHeightRef`, at most
`HOLD_LIMIT_MS`) and takes its new size when they answer. Without the hold
the section shrank and grew back in steps as each answer landed, and every
card below it jumped with it. The hold keeps a height, never the previous
session's rows. The Session card appears only for a context reading, a cost
or a goal the session really has, so an empty session shows no blank tile.

The docked column has no fill and no edge of its own; the cards carry the
tone, and a second tone and a rule behind them made the column read as a box
of boxes. A theme look
that colours the `work-status` part still paints it.

### Why lists fold and live rows never do

A session with dozens of subagents or workflow runs turned the column into one
long list where the work happening now was buried under history. Each list now
keeps what needs the user or is happening in view and folds the rest behind one
row (`WorkStatusRowFold`, `WorkStatusFoldRow`), reset when the panel shows
another session (`useListFold`):

- Subagents and Workflows show every running, blocked or waiting entry, then
  the newest finished ones (two subagents, one run), then "N earlier".
- Tasks shows five, active and pending first; Pinned and Context sources show
  three; Usage shows three providers.
- MCP shows servers that are on or need the user (sign-in, failure, busy) and
  folds the ones switched off. A server the user switched in this view stays in
  it, so switching it off does not fold it away under the pointer.
- A fold that would hide a single row shows that row instead.

Scrolling a capped list was the alternative and kept the history in view, at
the cost of a scroller inside a scroller.

Sections render nothing when they have no rows, so the panel collapses upward
instead of reserving empty space. Turn stats keeps its header for a
selected session even without metrics, so a saved collapsed state can reopen.

## What it is not

It is **not** a context-panel surface. It is not registered in
`lib/surfaces/registry.ts`, has no rail icon, no tab, no persisted width and no
resizer. The inline column fills the chat frame from top to bottom on the chat
background, with no divider or tint: its cards set it apart. Sections flow from the top in the configured
order, even when there are only a few. Over the transcript it takes the dropdown's
full edge, lit top and tight shadows included (`data-edge-floating`).
When it overlays the transcript, it uses the shared `oc-glass-panel` surface;
the inline card keeps its lighter, non-blurred fill instead.

## Placement

`ChatContainer` owns the state and renders through a portal into the chat
frame in `MainLayout`, outside the transcript's width pin. The pin includes
both the column and the right zone in its calculation of the final width.

The card tells the slot whether it wants its column through `reserved`:
switched on, room beside the chat (`roomy`, see below), and something to
show. The layout remembers this preference while the context panel covers
it, but the column itself shrinks to zero.

When the chat area also fits the context panel (`roomyBesidePanel`), the card
keeps its column beside the open panel (`besidePanel`).
Opening the panel slides it in from the window's edge
while the card moves with the chat's edge; closing reverses that. The
answer is known while the panel is closed too, so the commit that opens it
already animates to the final width.

Opening or closing the column starts the shared layout animation
(`beginLayoutAnimation`), so the transcript's width pin moves the text to its
final width in the first frame while the column slides, as it does for the
context panel. Without it the column's own width transition left the pin
idle and the transcript re-wrapped on every frame of the slide.

The card has the lowest priority in the row: it claims no room from the left
zone and never makes the session sidebar fold. A panel dragged wider stops
where the chat would drop under its own minimum next to the card, and the card
yields once the panel is released wider than it fits beside.

The overlay form stays inside the chat column in `ChatContainer`.

### Why the header carries context, Open In and the project action

The card yields whenever a rail panel needs its room. The header shows context
fill and any positive total cost unless the inline card shows its Session
section; the overlay form leaves the header's readout in place.
The header tooltip splits the cost between the session and its subagents.
When the Session section is visible in the card, its context row shows the
fill and any positive total cost, along with its cache-warming switch
and the note after compaction. Open In and the project action stay in the
header, which already shows their names in the buttons' tooltips.

### Why the card docks beside the panel instead of floating over the chat

A pinned card that floats over the transcript while a side panel is open was
weighed against it. Floating covers the transcript it reports on and needs an
opaque surface over moving text plus a rule for narrow windows. Docking uses
room the window already has and adds no setting: where the room is missing,
the card yields exactly as it did before, and the header still offers the
overlay.

## Visibility

`useWorkStatusVisibility` hides the panel when any of these hold:

- the user switched it off;
- the runtime is mobile. The phone shows the sections in its own tab, see
  below;
- the row cannot fit `WORK_STATUS_MIN_CHAT_WIDTH` of transcript alongside
  `WORK_STATUS_COLUMN_WIDTH` of panel. Only the threshold decisions are state
  (`roomy`, `roomyBesidePanel`); the width itself is not, because it changes
  on every frame of a sidebar animation and storing it re-rendered the whole
  chat each frame;
- the right zone's context panel is open and the row cannot also fit that
  panel at its own width (`sideZoneWidth`: the zone's stored size, or the tree
  width for Files showing only its tree), or the panel is expanded. The panel
  is looked up for the directory the app is effectively on, through
  `useEffectiveDirectory` and `normalizeContextPanelDirectoryKey`, the same
  key the rail and the panel use. It is deliberately **not** the directory
  this panel reports about: a managed Chat reports about none, and that empty
  key answered "closed" for a context panel that was plainly open.

The panel's width comes from the store, never from the DOM: it is the user's
setting, so a resize or a surface switch moves the threshold and the last
area reading is re-decided before paint.

`ChatContainer` additionally suppresses it in mini-chat and in expanded-input
mode. It remains available on a new-session draft: when the draft targets a
project or pending worktree, the panel uses that directory for project, MCP,
and usage readouts before a session exists.

Managed Chats never render or warm the Project repository section. A Chat draft
passes no fallback directory to the panel, so an active project's branch cannot
leak into it. The MCP section prepares the draft's own directory through
`prepareChatDraftDirectory`, shared with the first send.
MCP reads and toggles wait for that directory; they never use the previous
Chat's connections or the shared Chats root for a draft.

`rowRef` is a **callback ref, not an object ref**. An object ref gives no signal
when the node attaches, so the measuring effect read `.current`, found nothing
whenever the row mounted after the effect first ran, and only recovered on the
next unrelated dependency change — in practice, opening and closing the context
panel. `useWorkStatusVisibility.test.ts` covers a row that attaches late.

### Why the chat area is measured, not the chat column

**The width test must observe something the panel cannot resize.** The chat
column's width is an *output* of the visibility decision: hiding the panel
widens the chat, which would re-satisfy a chat-width test and re-show the
panel, which narrows the chat again — an infinite oscillation.

It measures the **chat area** — the container holding the chat and the context
panel together, marked `data-chat-area` in `MainLayout`. Measuring the chat row
instead reported a width still catching up while the context panel animated
closed, so the panel reappeared only once that number crossed the threshold:
the chat widened and then narrowed again. The chat area does not move when the
context panel opens. `useWorkStatusVisibility.test.ts` pins both properties.

### Why the area is taken at the width the sidebar leaves it

The session sidebar does move the chat area, over its own animation. The
decision uses the measured width plus what the sidebar still has to travel
(`sidebarPendingWidth`), re-decided in the commit that toggles the sidebar, so
the answer is the settled one from the first frame. The alternative, the width
as measured, flipped the answer mid-animation: collapsing an expanded context
panel unfolds the sidebar, the card took its column beside the panel while the
area was still wide, and gave it back when the area crossed the threshold, so
the slot animated twice.

The context-panel check mirrors `ContextPanel`'s own derivation: `isOpen` alone
is not enough, because a panel with no resolvable active tab renders nothing
and therefore displaces nothing.

## On the phone

The phone has no card. Its workspace drawer opens on a Work status tab
(`apps/MobileStatusPane.tsx`), first by default, that renders the same
`WorkStatusSectionList` the card renders, for the session on screen. It
replaced the drawer's MCP tab: the MCP section carries the same switches.

- **Its own hidden list.** `mobileWorkStatusHiddenSections` is per device and
  starts with Subagents hidden; the order is the shared
  `workStatusSectionOrder`. `useWorkStatusHiddenSections` picks the list by
  `isMobile`, so the sections dialog edits whichever one is on screen.
- **Usage is left out** (`useUnavailableWorkStatusSections`). The phone has its
  own Usage page, which reads better there than these compact rows.
- **Rows go where the phone can show them.** The rows read
  `useMobileAppActions`: Branch and Changes switch to the drawer's Changes tab,
  PR and Checks open the PR on the issues and PRs board by its link, and the
  Context row and the project's app and run controls are absent, since they
  need a desktop host. A row that opens something outside the drawer (a
  subagent's session, a pinned message, the board) closes the drawer through
  `LeaveWorkStatusContext`; the desktop card provides none. A Context sources
  link an extension opens in its workspace tab stays in the drawer, on that tab.
- **The phone's look, from the same primitives.** Under `WorkStatusTouchContext`
  (`touchContext.ts`) the primitives draw what the phone's Usage popover draws:
  a quiet heading over one toned card per section, rows at least 44px with a
  20px icon column, label then value on the end, text from the typography
  scale (`typography-ui-label`, `typography-meta`) so it follows the phone's
  text size. Sections take no props for it. The one section that reads the
  context itself is MCP: its switch moves from the icon column to the row's
  end, full size, where a phone puts a switch.
- The sections dialog opens from a button in the drawer's tab row, shown while
  this tab is open, rather than over the first heading as on the card.
- Sections mount only while the tab is on screen, so a closed drawer holds no
  subscriptions.

### Why a separate hidden list and not the shared one

Subagents are off on the phone unless the user turns them on, while on desktop
every section is on. One shared list could not hold both defaults, and a phone
and a laptop are set up apart anyway, as the drawer's tabs already are.

## In VS Code

VS Code mounts no `ContextPanel`, so `VSCodeChatArea` (`VSCodeLayout.tsx`)
hosts the inline card's column itself, beside the chat, and carries the
`data-chat-area` the visibility test measures. A wide editor tab or sidebar
gets the inline card, a narrow one the overlay. The width test there ignores
the context panel's store state: a skill citation still opens the right zone in
the store, and a panel nobody sees must not hide the card. The chat header's button is the
desktop header's toggle: `workStatusPanelEnabled` where the card fits, the
overlay where it does not. The run overview covers the chat there, so it hides
the card through `setChatCovered`, as a full-page surface does on desktop.

Rows that would open the context panel are readouts there, because VS Code
mounts no `ContextPanel`. A pull request row opens its URL in the browser, the
only surface VS Code has for one; a summary without a URL leaves the row a
readout (`prRowTarget.ts`).

## Data sources

Compact quota data refreshes through the shared three-minute quota timer, which
requests only providers enabled for this panel. Expanded account usage starts
its own read when requested.

| Block | Source | Notes |
|---|---|---|
| Context + cost | `contextUsage.ts` over `useSessionMessages`; cost via `useSubagentCostRollup` (own cost + every descendant subagent, recursively) | see below — the store getters cannot serve this |
| Cache hit | `computeLastReplyCacheHit` over `useSessionMessages` | the reply the context reading comes from; see below |
| Branch, ahead/behind, attention | `useGitStore` directory state | warmed via `runBackgroundNetworkTask(ensureStatus)` and refreshed from Git mutation hints |
| Changed files | `useGitStore` status `files` + `diffStats` | working tree, not session-authored edits |
| PR + checks | `useFreshestSourceControlVisualSummaryForBranch` | **read-only**; follows the freshest bound-identity entry for the branch |
| Subagents | child sessions from `useAllLiveSessions` (`parentID`) + `useAllSessionStatuses`; per-row cost from `computeRollup`'s `perChildCost` (each child's own subtree total, so nested subagent-of-subagent cost rolls up under its immediate parent row); all of it in `useSubagentRows`, shared with the Subagents panel | |
| Subagent activity and context | the child's own messages and parts in the directory store (`subagentActivity.ts`, `SubagentLive.tsx`), one leaf subscription per row | see *What a subagent is doing* below |
| Subagent report | the newest subagent report (`<background-result kind="subagent">`) in the parent: a report message for a background run, the call's own result for a foreground one (`useSubagentReports`) | recomputed when the parent's message list changes (per message, never per streamed part), with each message's and each part array's reports cached; nothing is read while the session has no subagents |
| Subagent blockers | directory `permission` / `question` maps | one subscription covers every child |
| Workflows | `useSessionWorkflowRuns` (`lib/workflows/store.ts`): the session's runs read once from the server, then kept current by `openchamber:workflow-run` events | only while workflows are shown: not in VS Code, and only with the workflow tool on (`selectWorkflowsShown`) |
| Usage | `components/usage/usageGroups.ts` over `useQuotaStore`, the scope of the session's machine (`nodeIdOfLocation` of the section list's directory), switching with the session; a machine that stopped answering keeps its last figures with *Last known* as the summary | grouping shared with the mobile popover; presentation is not: a provider line in the text colour with its logo muted (`ProviderLogo tint`), each provider folded by default to one line on the limit closest to running out (`pickProviderGlanceRow`), folded providers stacked like plain rows and an opened one followed by 8px, below only, so the row just clicked stays under the pointer; providers drag into the order people want (`SortableProviders`), saved as the order of `usageDropdownProviders`, so it survives reloads and every surface that lists usage follows it, opened to its limit rows under the name at the label x with a short reset time (`formatQuotaResetShort`) and compacted counts (`compactQuotaValueLabel`), full figures in the row tooltip; the collapsed headline compacts the same way and truncates its label before its value; values muted unless a limit is in its warning or critical band (`usageValueTone`) |
| Linked plans | `useProjectContextStore` plans of the session's project whose `session.sessionId` is this session | refreshed through `observeProjectContext` |
| Linked threads | `lib/linkedIssues.ts` over session metadata; state from tracked items | written by the flows that attach an issue or PR, and removable from the row; a linked PR that is also the checked-out branch's PR shows the branch summary, as its sidebar row does |
| Turn stats | `telemetry.ts` over `useSessionMessageRecords` | computed while authoritatively idle, including when collapsed; active mounts read warm records once for the previous turn, and again when history arrives if that found nothing; either rate above 5,000 tok/s is reported as unknown (see the two-rate description below) |
| Keep-warm switch | `useSessionWarmingStore`, mirrored from the server's `lib/session-warming` | on the Context row, shown only while Settings chose per-session warming and for a root session outside an isolated space; the tooltip's countdown ticks only while it is open |
| Goal | `useSessionGoal` | respects the Settings toggle |
| MCP | `useMcpStore` | the switch reuses `useMcpStore.setEnabled`; a failed toggle shows its error in a toast and leaves the switch usable |
| Pinned messages | `getContextObligatoryMessages` + `state.part`, else one `getSessionMessage` read (`hooks/usePinnedMessageLabels.ts`, shared with the phone's pinned row) | see below |
| Pinned notes and plans, memory counts | `useSessionKnowledge` over `useSessionKnowledgeStore`, the server's summary for the session | one store with the pin toggles in Project knowledge and the phone's pinned row; read again when the session's pins change, when the owning project's notes or plans change and when the stored memories change (`storedRevision` of `useAgentMemoryStore`, moved only after the server confirmed a delete, because a count read during it is the old one). A failed read keeps the last answer |
| Tasks | `useSessionTodosStore`: the server's list for the session (`packages/web/server/lib/session-todos`), read once by `useLoadSessionTodos` in `WorkStatusPanel` and in the mobile Status pane (outside the section list, which the pane unmounts while an `off` Tasks leaves every section hidden) while the panel is visible and Tasks is enabled in its section layout, or while the Panel sections dialog is open (so a hidden Tasks section can still be discovered and turned back on), then kept current by `openchamber:session-todos` events | listed only once the server says OpenCode's experimental `todowrite` tool is on in the session's directory; while it is off nothing is read or shown. VS Code has no such route, so the loader never reads there and Tasks stays unlisted |

### Subagent rows

Subagent status uses the Tasks section's leading icons: blue for busy/retrying,
green for idle, and a neutral clock while status is unknown. A successful status
snapshot of the panel's directory also establishes idle for omitted children,
skipping sessions whose status was invalidated. That snapshot is the server's
list of running sessions (`getActiveSessionStatuses`): the host's covers every
host directory, a space's covers only that space. So it covers a child in any
directory on the same side of that boundary, including one that moved to
another worktree (`session_move`); comparing the directories themselves left
such a child on the clock forever once the page reloaded after it finished.
The global status store fills the gap for children the snapshot does not cover:
a child it holds as busy runs, and one it saw settle is idle (or failed).
Permission requests and questions take precedence with a warning icon and text.
Running rows reuse `SessionActivityDuration` and its shared one-second ticker
for the current turn's elapsed time, including retries and waiting within that
turn. No timer is shown until the activity store has an observed start; blocked,
settled, and collapsed rows do not mount a running counter.

Rows are ordered newest first by creation time, never by last activity, which
reshuffled them on every step and moved them under the pointer. Rows group by
state first: blockers, then running, then unknown status, then finished (done
or failed, with no pending blocker). Creation order holds within each group, so
a fully finished list reads as it did at launch.
The section derives per-row cost with `computeRollup` over the live-session list
it already holds instead of opening a second subscription through the hook.

Directory bootstrap publishes each session page as it arrives, so subagent rows
do not wait for unrelated older history pages. Partial pages add coverage without
removing cached sessions. Only the completed list establishes authoritative
coverage and removes absent records; newer live updates and deletions win over
both partial pages and the final snapshot.

Each row has a second line. A working subagent's is its agent and model, led
by a retry or by how long it has been silent when either holds (the current
tool call changes every few seconds, too fast to read in a row, so only the
Subagents panel shows it); a finished one's is how long it ran, then its agent and
model; any other row shows the agent and model. The figure that changes
leads in both, so long agent and model names truncate before it does. The report never takes that
line: who ran the work is what the row is scanned for, and the report's
first line sits in the tooltip, the whole report in the panel. The value column
adds the context fill while the subagent works or waits on the user, muted
until the header's warning band. The tooltip holds the agent, the model and
the report line whole. Tokens in the value column are what the subagent spent on its own work:
input, output, reasoning and cache writes, from its session record. Cache
reads are left out, as the Workflows panel leaves them out: each step
re-reads the whole cached prompt, so a 25-step run read 2.2M from cache
while its own work was 118K. The heading's button opens the Subagents panel
(`components/chat/subagents`) where a context panel exists; on the phone and
in VS Code it is absent.

### What a subagent is doing

OpenCode streams a child session's steps and parts into its directory's
store, whether or not anyone opened the child's chat. That is the parent's
store until the child moves to another worktree, so the row reads the
child's own directory, never the panel's. It skips plumbing messages (a
report from a nested subagent, a system notice) to find the step in progress
(`getLastConversationMessage`), so a report landing during a long command
does not turn the command into silence. The row reads
(`readSubagentActivity`): a running or pending tool call with
its argument and, after 10 seconds, its own time; reasoning or text still
streaming; a retry with its countdown; or, when nothing streams and no tool
runs, a wait since the last progress, shown as the last tool call until it
passes 90 seconds (`SUBAGENT_SILENCE_MS`) and then as silence in yellow. A
long command is a running tool, so it never reads as silence. A child that
started before the window shows only what arrived since: enough for "what
now", never a step count.

Each row subscribes on its own, with a selector that returns the activity as
a string. Text streaming into a part changes nothing the row shows, so it
re-renders nothing; the one-second clock ticks only the line itself.

#### Why reports follow the parent's message list and not the store

A store selector runs on every flush of the directory, streamed parts of any
session included. Collecting reports there walked the whole parent history
per flush, so the hook subscribes to the parent's message list instead, whose
identity changes once per message: a background report is a message, and a
foreground call's step completes as a message update after its result. An
earlier version subscribed to a string naming every report source and kept
it only as a `useMemo` dependency (`void fingerprint`); the React Compiler
dropped that unused read and the reports never refreshed.

#### Why the activity selector remembers its inputs

The row's selector also runs on every flush. It returns the last answer while
the child's message list, the parts of its newest step and its status are the
same objects, and a tool call's label is cached per part object, so a large
patch or script is described once, not once per flush. In the section the
selector keeps only what can raise an alert (`subagentAlertInputs`: a retry,
or a wait with its start), so a new tool call re-renders nothing and the
one-second clock runs only while a row waits or retries.

#### Why the activity leads the second line

The agent and model came first in the design, and a real model name ("general
· DeepSeek V4.1 Flash 1017") left no room for the call, which is the part
that changes. So the activity leads and the identity truncates first.

### Turn stats

The section follows Usage by default and reuses the panel's existing rows. Only its header
has an icon; metric rows use labels and values without leading icons. It starts
folded: its rows took more height than the rest of the card, and the header
line carries two of the figures people scan, joined with ` · `, folded and
open alike, so it fits the card: elapsed time plus cost when the turn cost
something, response speed plus elapsed time when its cost is absent or zero
(a subscription, a local model). Once the user opens or folds it,
`workStatusExpandedSections` keeps that choice. It
reads already-loaded records without fetching history. The newest turn needs a
preceding user message and completed assistant steps. A truncated or unfinished
turn has no whole-turn result; later materialization can supply it. A newest
user message with no reply yet arrives while the session still reports idle, so
the section computes the turn before it instead and flags it as the previous
turn. Computing nothing there would commit an empty result just before the
session turns busy and blank the section for the whole run.

Two rates answer different questions. Response speed uses the final assistant
message's output tokens divided by the union of its nonempty text intervals.
It excludes initial waiting, reasoning tokens and reasoning time, and earlier
tool steps. It requires complete, valid text timing and a final message without
tools, errors, synthetic text or ignored text. This measures text delivery from
the live text timestamps, not provider-side decode speed. The header's rate is
only this one; unavailable response timing never falls back to whole-turn speed.
OpenCode stores no timing for text, so a reloaded or never-watched turn has
text stamped with its step's `created` and `completed`. A text start equal to
`created` is that stamp, so Response speed is unknown after a reload.

Hiding it there was weighed against one window for both cases, the whole final
step from `created` to `completed`. That window gives the same number live and
after a reload, but it counts the initial wait and reasoning, which the row's
tooltip excludes, and it read about half the live rate on real turns. A missing
number is better than a second, lower one for the same turn.

Whole-turn speed uses output plus reasoning tokens from every step, divided by
elapsed assistant time minus the union of completed and failed tool intervals.
Waiting for each model response remains included. Invalid or missing inputs
omit the dependent metric rather than becoming zero; reported zeros remain
valid. TTFT averages the earliest text/reasoning start delay from every step,
only when all steps have a valid sample.

"Average first output" is a separate row from OpenCode's `time.firstToken`
on each step: when the provider streamed its first output of any kind, a tool
call included. It is hidden when any step of the turn lacks the field (steps
written before OpenCode 2.3.0). It does not replace TTFT: a step that opens
with a tool call would change what TTFT means, so the number would no longer
be the time to the first visible text.

Either rate above 5,000 tok/s is reported as unknown. No provider streams that
fast, so such a value means the measured window is broken: a tool that runs
for nearly the whole step leaves a residual of a millisecond, and a text
interval can be equally short. The row is omitted rather than shown wrong.

Elapsed time is wall-clock time from the first user message in the turn through
the final assistant completion. It includes model waits, tool execution,
compaction, and other gaps; it is not used as a throughput denominator.

Metric labels stay short. Every row is a single hover and keyboard-focus target
for a shared tooltip that opens above the row after a 300ms hover delay, with a
portal outside the panel's scroller. Tooltips explain the measurement in every locale. The token row uses
compact input/output arrows; its tooltip gives full counts and explains that
input excludes cached tokens and output includes reasoning across all steps.

Records subscriptions stop while busy, retrying, or awaiting
status authority. Explicit idle events or a successful directory status snapshot
allow computation even when collapsed: the headline remains visible
and updates when a turn completes, after a remount, or when idle records change.
The collapsed body stays unmounted. One component-owned committed result keeps the
headline and rows stable during the next active turn. Whenever the shown numbers
belong to an earlier turn (a pending prompt, or a busy or retrying session), the
header says "Previous turn", followed by the same two figures.
Opening or reopening the section mid-run reads already-loaded, revert-filtered
records once per scope, without fetching history or subscribing to streaming
updates. It excludes the entire newest user-bounded turn, even if some of its
assistant steps have completed. Missing or incomplete previous history shows no
numbers until idle. The retained result's identity includes
runtime, normalized directory and session. Scope changes discard it; fresh empty
or reverted records clear it. There is no global message-ID cache. Corrections
to existing message/part identities invalidate the current result.

### Why active mounts read history once

The mobile drawer unmounts its sections when closed, so component retention alone
loses the previous turn on reopen. One warm-store snapshot recovers that turn
without adding streaming work or history requests. The newest user-bounded turn
is excluded because a completed tool step does not prove that turn has finished.

### Context usage has its own computation, on purpose

The header's readout cannot serve this panel, and the panel once failed in two
ways by sharing the header's old `useSessionUIStore.getContextUsage` getter:

1. The header reads the current session's messages with **no directory**,
   resolving to the *current* directory's child store. A session held by
   another directory — a worktree, or the moment after a directory switch —
   reads as "no messages", and the readout vanished while the header still
   showed a value.
2. The getter was **imperative**, as is `useConfigStore.getCurrentModel`.
   Selecting one yields a reference that never changes, so calling it during
   render subscribes to nothing; the readout went stale across session switches.
   The header now reads through `useSessionMessagesSelector`, which subscribes.

`contextUsage.ts` therefore computes the same quantity from messages the panel
has already subscribed to for a known session and directory, and the panel
subscribes to `currentProviderId` / `currentModelId` for the limits.
`contextUsage.test.ts` pins the arithmetic — notably that the *latest*
reporting assistant turn is the answer, not a sum across turns.

Which message is "latest" is decided by `findLatestContextFill` in
`stores/utils/tokenUtils.ts`, shared with the VS Code header, mini chat,
mobile metadata, context sidebar and the context rail's ring icon
(`layout/ContextRailUsage.tsx`, which re-renders only when the reading changes
and reads cost only while its tooltip is open). A finished compaction's own record (a
`compaction` message with `status: 'completed'`) is not a reading: its tokens
describe the summarizing request,
whose input is the pre-compaction history. Until a later response reports
tokens, the fill is `compacted` and every surface shows a dash, never the older
pre-compaction number. A compaction still running, or one that failed, has not
changed the window, so the previous reading stays.

Two further rules on this readout:

- The displayed percentage is computed **unrounded**. `clampPercent` applies
  `Math.round`, so routing the display value through it turned 33.6% into
  "34.0%" and made the panel disagree with the header. Rounding is still right
  for the colour threshold, which is what the header feeds it.
- When the model exposes no context limit, the percentage falls back to the
  store's own default limit instead of disappearing.

There is no cost-only fallback row. A row labelled "Context" showing nothing but
a price is not a context reading; cost rides along with the percentage or waits
for it.

### Why the cache reading shows the last reply and not session totals

On desktop the Context row carries its meter between the label and the
reading, and the cache hit leads the muted line under it as "Cache 99.9%"
(the full name and what it means in its tooltip), with the session and
subagent cost split at the line's end when there is one, or on a line of its
own when it does not fit there, so the amounts are never cut off. With no cache
reading the split stays at the line's end while it fits, so it does not jump
when the reading goes away. Text that wraps begins at the line's start. A narrow
line breaks only after the dot, keeping each label with its amount. Hidden in a tooltip it
went unread, and it is a figure people watch. It is a row of its own on the
phone and when there is no context reading to attach it to. The cache reading answers "what is the provider caching now":
the cache hit of the reply the context reading comes from, on every surface.
Its output was dropped as uninteresting for one reply. Whole-session totals
were tried here and dropped too: they span every
compaction, so a session's 97% average says nothing about the prompt that
goes out next. They stay in the context panel's overview
(`computeSessionTokenTotals`), read off the session record, which OpenCode
adds every step's usage to; summing loaded messages would shrink as a long
session keeps only its tail. Their "Input" counts the whole prompt, cache
included, since OpenCode's `input` is only the uncached part.

### Pinned messages load only what they need

Pins are most useful on a long session — which is exactly when the pinned
message sits before the loaded part of the transcript. Session metadata keeps
the pin's id, time, role and owning `sessionID`. A child accepts only its own
explicitly owned pins. It accepts a legacy ownerless pin only when its message
was created strictly after the child; missing session ids and incomplete child
timestamps fail closed. Root sessions, including user forks, keep inherited pins.
A pin that is not loaded reads its one
message from OpenCode (`opencodeClient.getSessionMessage`) for the row's text.
That read targets only the displayed session and never walks to a parent, and the
row keeps only a text part whose session and message ids match the pin, so a
parent's text cannot supply the label. No session is materialised for it, a loaded pin
costs nothing, and a failed read leaves the placeholder until the section mounts
again. The reads live in `hooks/usePinnedMessageLabels.ts`, keyed by host, session and
message, and the phone's pinned row uses the same ones: a label either surface
read is not read again by the other. A read the server answered with not found
is kept as missing. The section still lists that pin, so it can be unpinned,
while the row leaves it out.

### Why pin ownership filtering applies only to child sessions

Child and subagent sessions must not display parent pins. User forks retain
their existing pin inheritance and compaction cursor. Copied messages receive
new ids, so mapping inherited pins to forked messages needs a separate change.

### PR status is deliberately read-only

The panel never calls `startWatching`. PR watching is owned by the background
tracker, and its concurrency gate exists because per-consumer PR fetches once
saturated the browser's connection pool and stalled startup for ~20s. A panel
that started a watch per open session would reintroduce exactly that fan-out.
The PR surface can watch a concrete remote while passive readers initially know
only the automatic remote key, so the panel reads the freshest entry for the
directory and branch across remote keys. This keeps its PR and checks rows in
sync with the live PR surface without adding another request owner.

### Why checks read "7/9" and not one word per state

The Checks row shows passed out of all after a dot in the run's colour: red
once any check failed, yellow while any still runs (the dot blinks on the
shared clock), green when all passed. Skipped and neutral checks count as
passed, as the server's summary counts them. This is the form GitHub's pull
request list uses, so the number reads the same in both places. The row once
showed "1 failed" or "2 running" alone, which gave no sense of how far the run
was; the per-state counts now live in the row's tooltip.

### Changed files come from git status, not the session

`Session.summary` looks like the obvious source and does not work. OpenCode's
`SessionSummary.summarize` writes `{additions: 0, deletions: 0, files: 0}` at
the start of every turn and then fills only the **message**-level
`summary.diffs`; session-level totals stay zero forever. The `session.diff`
event is reset to `[]` in the same place and carries real content only on
revert, so `state.session_diff` is not an aggregate either.

That leaves two honest options: aggregate per-message `summary.diffs` across
every turn, or read git status. The panel reads git status — it is
authoritative, already cached per directory, costs nothing extra, and sits
directly under the branch row where working-tree state is what a reader
expects.

The consequence is a real semantic difference: this counts the working tree,
including edits the user made by hand and excluding session edits that are
already committed. If a session-authored count is ever needed, it has to come
from aggregating message summaries, not from `Session.summary`.

One exception: while the directory is a worktree whose creation has not
finished (`useWorktreeBootstrapPending`), the working tree transiently holds
bootstrap files that the initial git reset is about to remove. Those are not
changes on the branch, so the panel neither fetches status nor renders the
changed-files row until the bootstrap settles, then forces one status fetch so
the row reflects the reset tree rather than a mid-creation snapshot.

### Workflow rows

The Workflows section lists the runs the session proposed
(`packages/web/server/lib/workflows`), newest first. Where the context panel
exists (desktop and web), a run is one row that opens it in the Workflows
panel (`components/chat/workflows/WorkflowsPanel.tsx`), which shows its agents,
log, result and script. The row carries Run and Don't run while the run waits
for approval and Resume after a failure or a stop; a running run shows its
current phase and how many of its agents finished; a finished run's icon is
its state, with no word beside it, as in Subagents. Stop lives in the panel
and on the chat card. On the phone, which has no context panel, a run's row
carries the same actions plus Stop, an open run lists its phases with how many
agents finished and each phase its agents, and a finished run folds to its row
until pressed. An agent row opens its session like a subagent row
(`useOpenChildSession`, shared with the Subagents section).

A workflow's agents are child sessions of the session too. The Subagents
section leaves them out, so a run of fifty agents does not bury the session's
own subagents and each session shows in one place.

While workflows are not shown (VS Code, or the workflow tool off) the section
exists in no list: the panel and the sections dialog both drop it (`useUnavailableWorkStatusSections`),
so the dialog never offers a section that stays empty. Its id stays in the
saved order, so it comes back where the user put it.

## Section order

The default order is by durability:

1. **Session** (goal, context, cost), **Project** (attention, branch,
   changes, PR, checks), **Recap**, **Usage**, **Context sources**, and **Turn stats**
   (session telemetry: throughput, duration, TTFT, cache hit rate) — true for as
   long as the session is open. Usage sits here rather than lower down because a
   spent quota stops the work outright, and Context sources because it holds the
   linked issue and PR, which tell what the session is about;
2. **Subagents**, **Tasks** and **Workflows** — what is happening right now;
3. **MCP** and **Pinned messages** provide supporting material.

Recap uses the same paragraph and inline Markdown cleanup for all sessions.
For a lead, it reads the team summary and date from `openchamber.lead.summary`
on the first render. The date uses the section header's trailing metadata slot.
Only Overview shows an outdated label or a refresh failure.
The reader mounts only for a lead with a known directory. A change of
lead mark discards any earlier summary, including a late server response.
The visible expanded section follows Overview's change signals, language,
15-minute cooldown and shared server generation. A hidden panel, background
tab or collapsed section requests no refresh. Without a saved summary the
section takes no space. Its first read depends on the open panel, so even
a dock with no other sections can show the first result. Once text arrives
from metadata or Overview, the paragraph must be in view for refreshes. A newer summary
updates the paragraph and date in place. VS Code keeps the ordinary recap.

Ordinary Recap shows the session's last complete summary throughout a new turn. A fresh
summary replaces the text in place. Recap starts expanded and keeps the user's
choice across summary updates. With generation disabled, no summary yet,
or a reverted session, the section takes no space.

The sections dialog has drag handles for changing this order, including hidden
sections. A drop updates the panel immediately. `workStatusSectionOrder` is a
profile preference persisted through the settings registry and the local UI
store. Missing or empty order uses the default; duplicate and obsolete ids are
discarded, and new sections append in default order. Saved lists missing Recap place it after the later of Session and Project. Tasks goes immediately after Subagents in saved lists that lack it. Visibility
changes never alter positions.

Clients saved the default as their order without the user choosing it, so a
saved list can't tell a choice from the default on its own.
`workStatusSectionOrderExplicit` turns true on the first drag. Without it, an
order that matches the old default with Context sources last moves that section
up, on load and on each settings apply; any other order stays. The marker keeps
a user who drags Context sources back to the bottom from being moved again.

`WorkStatusPrimaryGroup` supplies Session and Project through a composition
callback so the panel can place them independently while retaining one set of
data subscriptions. Keyed fragments preserve mounted sections and DOM order;
sections that render nothing leave no spacing wrappers. Secondary elements are
created by the panel, so primary readout updates do not rerender them.

The overlay's outside-click and Escape dismissal pauses while this dialog is
open, since the dialog is portalled outside the panel. Menus the panel opens
carry `data-work-status-popup` for the same reason: a dropdown's items render in
a body portal, so an unmarked press on one reads as an outside click and closes
the card before the item's action runs. A menu added to the panel later has to
carry the marker too.

The first line of the first rendered card reserves space on its right for the
panel's settings button: its heading, or its first row when the card has no
caption (Session and Project). The scroller selects the first actual section
DOM node, so hidden and empty sections do not claim that space, and only that
line is inset, leaving the rows under it at full width. Heading summaries
truncate within a bounded share of the available width so project names and
usage summaries cannot push actions under settings.

## Extension sections

An installed extension can add its own section (`contributes.statusSection`,
see `packages/sdk/DOCUMENTATION.md`). `WorkStatusExtensionSection` draws the
header from the extension's `statusTitle` (else its name) and panel icon, and
its body is a `PluginPane` with `surface="status"`: the same sandboxed iframe,
guest-scoped token, context, grants and pause gates as a rail panel. A paired
machine's section uses `MachinePluginPane` with `surface="status"` for its
`statusEntry` or runs its `statusSource` against the machine's service with the
machine's own directory path; its title and icon carry the machine's identity
like a machine panel.

Cost is bounded by mounting. The frame exists only while the panel's content is
mounted, the section is visible, and the section is expanded; the collapsible
drops its children when folded. `PluginPane` itself is lazy-loaded, so a panel
without extension sections never loads it. The frame's height starts at the
manifest `height` (default 120px) and follows the guest's `setHeight`, clamped
to 24..480px; taller content scrolls inside the frame, never the host. The last
requested height is remembered per extension id and version for the app
session (a module-level map, one number per installed extension), so folding
and reopening a section does not jump back to the manifest default.

An extension section is expanded by default unless its catalog row declares
`statusDefaultExpanded: false`; an explicit saved expansion choice wins. A row
with `statusRequiresProject` is absent, including from presence reporting, when
the panel has no actual Work Status directory. Status-frame controls exist only
while that expanded frame is mounted. A project change clears the header controls;
the guest republishes them from `onDirectory`. Workspace subscriptions and other
in-flight requests survive that project change. One or two controls use the header action
slot; three or four use a two-column row below the title. Folding removes the
controls with the frame rather than retaining a hidden controller.

An expanded extension can also open a sandboxed anchored popover outside its
body iframe. The host positions the card and loads the same approved entry
with `surface: 'popover'`. Folding or hiding the section removes the card with
its owner; project/runtime and authorization changes also dismiss it. Pointer
travel into the card and keyboard dismissal are handled by the SDK anchor
helper and the host overlay controller. This does not increase the status
frame's 480px height limit. The public contract is in `packages/sdk/API.md`,
under Anchored popovers.

### Sections the app draws

An extension that declares `statusSection.source` gets no frame. `WorkStatusGuestView` reads its service (`lib/guests/status-view.ts`) and draws the answer with the panel's own row vocabulary: the same 28px rows (a row of wrapped chips grows instead of spilling onto its neighbours), muted text, tone colours from the theme, pills for chips and badges, the shared `Button`, `Switch` and dropdown. The body is mounted under the same rule as a frame (shown, expanded), so reading starts and stops with it. Reads pause while the document is hidden. Header controls in the answer go through the same `GuestStatusControlBinding` a frame's `setStatusControls` uses, so `StatusHeaderControls` draws both.

The source receives the directory and session shown by Work Status. Drafts have no session ID, even if the source path names one. The host keys the section content by extension installation, package revision, source path, directory, and session. Changing that scope clears its rows, header controls, and summary at once, even while a read or action for the previous scope is still pending. Closing the panel keeps the section in the closing content until the fade ends, like every other section, and the panel unmounts it with the rest. The old poller drops late reads. An action that finishes after its body unmounts cannot refresh a replacement section, and a failed action still reports the failure to the user who clicked it.

A failed read keeps the last view on screen, faded, under an error note; before the first answer the body says it is reading. A button that asks for confirmation reserves the width of both labels, so arming it never moves the row. An action holds its control, in a row or in the header, while the request runs, shows a chosen value at once, and keeps it until a read that started after the service's answer is on screen (`StatusViewPoller.refresh` resolves then), so a read already under way cannot flip it back. A refused action drops the choice and shows the service's message, or a generic one, in a toast. A row's tooltip covers the whole row, except on a row with a chart, whose own hover label owns the middle; there the tooltip sits on the label.

#### Why the summary stays with the header

The folded header can show the latest summary supplied while the section body was open, either from a source-backed `GuestStatusView.summary` or from an expanded status iframe calling `host.setStatusSummary`. The section records the value when it arrives, even if source rows have yet to render, and ignores deliveries after a fold. Keeping only that text lets folding unmount the iframe or stop source reads. A source view without `summary`, or `setStatusSummary(null)` / blank text, clears it; a failed source read leaves the last successful value. An unopened section has no sample. Changing project, session, or extension installation/revision clears the remembered summary without remounting an open iframe, so subscriptions and in-flight requests survive the switch while no stale reading carries across work. `PluginPane` and `MachinePluginPane` number each project and session switch (`useGuestStatusSummary`) and refuse a summary sent under an earlier number, since a message from the still-open iframe can arrive after the switch. A language change keeps the sample until the next update, and an expanded source section keeps its pending actions while it reads in the new locale.

#### Why the host polls and not the service pushing

Polling a path keeps the service a plain HTTP handler, which is what every extension service already is, and reuses the authenticated `service/request` proxy with its pause, approval and size checks. A push channel would save requests while nothing changes, but needs a socket per section and reconnect logic in every extension. The interval has a floor of one second, reads never overlap, and a hidden document reads nothing.

#### Why only theme tones and not colours

The section sits among the app's own sections and follows the theme, light and dark, without the extension knowing either. An extension that needs its own colours keeps its frame.

#### Why rows keep their objects between reads

`createGuestStatusViewReader` returns the previous view untouched when the answer's body is byte-identical, and otherwise reuses each row object, and the header controls, whose JSON did not change. Rows are memoized by identity and the header binding follows the controls' identity, so a sample that moves one number redraws one row instead of the section and its header.

`useWorkStatusExtensionSections` lists active guests with a `statusEntry` or `statusSource` from
the catalog store (`useGuestStatusSections`), for the desktop panel and the
phone's Status tab alike: a section is a narrow frame or the app's own rows,
so it needs no phone opt-in. On a paired machine's session the list is that
machine's catalog instead, with each guest's id rewritten to
`node:<machine>:<id>` and its title carrying the machine name; the hub's own
sections are absent. Machine `statusSource` reads and actions go through the
hub's machine call route with the machine path as `directory`, and link clicks
use the machine URL rules. It is empty on VS Code, which loads no guests;
the panel is hidden there anyway, but the empty list is explicit rather than
an accident of visibility. The rail, or the mobile shell, owns loading the
catalog. On the phone an extension's controls (header buttons and selects,
row actions in a `source` section) keep the desktop's `xs` button grown to the
36px touch floor (`TOUCH_CONTROL_CLASS`).

Section ids are `ext:<extension id>` for this computer's extensions and
`ext:node:<machine>:<extension id>` for a paired machine's, so the same
extension on two computers has its own saved position and visibility. They
share the persisted order and hidden lists with built-in ids. Sanitizing keeps
well-formed ids even when the extension is not installed, because settings
load before the catalog and a paused or reinstalled extension should come back
where the user put it. `resolveWorkStatusSectionOrder` drops unavailable extension ids from what the
panel and the dialog show and appends available ones the saved order does not
know. A drag in the dialog writes the shown order followed by the saved ids it
did not show. "All hidden" and "Show all" count only sections that can
actually be shown. Extension rows carry an "Extension" label and no settings
search anchor (they are dynamic entities).

## Switching it off

A persisted preference (`workStatusPanelEnabled`) drives a header toggle, and a
dialog behind the equalizer icon switches individual sections off. Hidden
sections are stored rather than visible ones. Every section, including Turn
stats, is enabled by default. UI-store v21 migration and server-list hydration
remove the old automatic telemetry hiding unless `workStatusHiddenSectionsExplicit`
records a user-chosen list. Explicit hiding and other hidden sections survive.
The marker and list travel together through autosave, sanitization, and server
settings; an empty list enables everything. Complete settings
snapshots own this preference; unrelated partial save echoes leave it unchanged.

`workStatusPanelVisible` is separate and transient: the switch can be on while
layout still refuses the panel. The header's project/branch line and the git
rail read it to drop the readouts the panel already carries, and it is deliberately not persisted — it
describes the current frame, not a preference.

## Appearing and disappearing

The column reveals fixed-width content by animating its own width and opacity
on the sidebar's duration and curve (`LAYOUT_ANIMATION_MS` and
`LAYOUT_ANIMATION_EASING`; zero when `layoutAnimations` is off). It stays
mounted wherever it could ever show, so the fade has something to animate;
its content is dropped once the fade finishes. A card whose sections all
reported nothing gives its column back. When it is shown again the presence
count starts optimistic, as on first mount, so the column is not given back
for the frames before the sections report.

An empty card is a border around a settings icon, which reads as a fault. Each
section decides for itself that it has nothing to say, so they report through
`presenceContext.ts` and the panel collapses when none rendered. Deriving that
at the panel level would mean duplicating every data source the sections read.

There is one deliberate exception: when the user hides every section, the card
stays visible with a localized empty state and section controls. Collapsing that
state would also hide the only recovery path. A panel with enabled sections but
no data still follows the presence reports and collapses as before.

The scroll offset resets on session change: restoring one session's offset into
another's shorter panel lands somewhere arbitrary.

The Subagents section opens itself when subagents appear where there were none,
on that edge only: re-expanding on every count change would fight a user who
just collapsed it.

Its expanded list is capped at eight two-line rows and scrolls independently,
so a session with many subagents does not crowd every section below it out of
the panel.

## Collapsed Usage headline

Collapsed, the Usage section shows one quota rather than a mode word: the
**shortest window reported by the provider the composer is pointed at**. A
5-hour bucket answers "will the next turn land"; a monthly one does not.

Selection rules live in `usageHeadline.ts` and are pinned by
`usageHeadline.test.ts`:

- provider ids are matched directly, with a small alias table for the ones that
  diverge from OpenCode's (`openai`/`chatgpt` → `codex`, `anthropic` → `claude`,
  `gemini` → `google`);
- an extension's group is keyed `ext-<guestId>`, so a direct id can never be
  one: when the direct match finds nothing, an extension whose
  `contributes.quota.providers` is exactly the composer's provider id (no alias)
  is taken instead. That list is a credential grant and a reply does not say
  whose windows it reports, so an extension declaring several credentials stays
  in the expanded list only. A declaring extension with no row that has a value
  to show (a failed first read, a reset time without an amount) is skipped for the next one; a direct id match wins when both could
  claim the provider, so a built-in keeps the headline it always had;
- model-scoped rows are skipped while any provider-level row exists — a
  per-model quota is not the provider's;
- rows without a window duration (credit balances, tool counters) are a last
  resort, never preferred over a real window;
- **no match in either place means no headline.** The section falls back to the
  display-mode label, because showing an unmatched provider's quota would read
  as the active one.

## Provider status line

A provider with no windows shows its status (an error, "no rate limits") on its
own row, at the row's end. The status sits inside the label, not in the row's
`value`: a value never shrinks, so a long error such as an expired key with its
fix ran past the panel edge and pushed the provider name out. The status keeps
its full width while it fits, the name truncates first, and a status longer
than the row less a stub of the name truncates too, with the full text in the
row's tooltip.

Claude, when its latest refresh failed while its earlier limit rows stay on
screen, reads "Stale" beside its name, with the time of the last successful read
and the failure in the tooltip, as an account row does in the expanded view. The
phone's usage popover has no tooltips, so its card shows the time as text. The
result carries that read's own `fetchedAt` when the server answers with kept
numbers (a rate limit, or a Claude access token that ran out while its login can
renew it). Other providers keep their earlier display.
A provider whose result says `loginExpired` reads "Login expired. Reconnect in
Providers", on its own row without limits and as the first row over kept ones.
It opens the login the verdict names, whatever login the kept numbers came from:
the Claude Agent page for `'claude-code'`, the Providers list otherwise.

Providers with limit rows have a disclosure on their name row. They start open
and fold independently of the Usage section. The active headline and refresh
still use all the same quota data when providers are folded. A status-only row
has no disclosure; if limits return, the provider's previous choice applies.
The account name truncates first in a narrow panel, and its full text is the
row's tooltip: the label sits under the row's click target, so a `title` on the
name itself would never show.

### Why compact labels travel with the quota result

The reader knows which credential it used. Joining to the active account in
the client would give another login's name to CLI or home readings and would
add an inventory read to compact. Unidentified local readings name only their
source (Claude Code, `CLAUDE_CODE_OAUTH_TOKEN` or Codex CLI) and say in the
tooltip that the account is unknown.

### Why folded provider rows stay mounted

The provider body uses `hidden` to leave the layout, tab order and accessibility
tree. Unmounting it on a provider fold would reset the pending state of a gift
reset already underway, making a second press possible on reopening.

## Limit resets

A limit reset the account still holds (Claude's "Limit resets", Codex's banked
resets) is an icon before the value of the limit it refills
(`limitResetPlacement.ts`): a 5-hour reset on the 5-hour row, a weekly one on
the weekly row, a model's on that model's row. A reset with no row of its own
(Codex's general credit, a model the user hid) sits on the first row with a
percentage; only a provider with no limit rows at all gets a row of its own for
its resets. The icon's tooltip says what it restores, how many are left and when
the first of them ends (`formatQuotaResetLabel`). The server groups and counts
them (`packages/web/server/lib/quota/DOCUMENTATION.md`, *Limit resets*); the
panel only words the kind.

The list is not part of the usage result. `hooks/useLimitResets.ts`
reads it for Claude and Codex from the session's machine
(`GET /api/quota/<provider>/limit-resets`) only while someone looks at it: when
the panel is visible and the Usage section is open, when the section's refresh
is pressed while it is open, and after a spend. Usage polling never asks for it,
because the Claude list is only given to a request that names itself Claude
Code. A failed read keeps the provider's last list for that machine, and another
machine's list never shows. The icons belong to a provider's compact group,
which the account view keeps for every provider it cannot read per login.

A reset that can be spent now (`spendable`) makes the icon a button
(`components/usage/UsageLimitResetButton.tsx`); one that cannot, and every reset
in VS Code, whose webview has no bridge for the spend route, keeps the icon
disabled so the count stays one hover away. The button asks first,
in a dialog with a sentence that says what this kind of reset restores and that
it cannot be undone; only the dialog's action sends the request, and a second
press while one is running does nothing. The button spins until the request and
the read after it have settled, and a toast says one of three things: the reset
was used; it was not, with what the provider answered; or it could not be
confirmed (the server's `RESET_UNCONFIRMED`, a 5xx that carries no code, or no
answer from the server at all), under a title that does not claim the reset was
kept. A 4xx without a code was answered in front of the route, an expired UI
session for one, and reads as not used. The spend goes to the machine whose usage
is shown and names the sign-in marker the list came with. After a spend,
confirmed or not, that machine's usage and reset list are read afresh; the usage
replaces what was shown even when the provider fails that read. The dialog
carries `data-work-status-popup`, so a press in it does not close the floating
card.

### Why the reset sits on its limit and not on a row of its own

A row per kind of reset repeated, in a sentence, the limit right above it
("Weekly resets available" under "Weekly"), and with a date and a count took a
second line's width for one number. On the limit's row the icon says which limit
it refills by where it is, and the details wait in the tooltip.

### Why the reset button asks first when the gift button does not

The Z.ai gift button is disabled while its limit is nearly full, so a stray
press costs little. A Claude or Codex reset can be spent at any usage and is
worth a week's allowance; one press without a question would be too easy to
regret.

### Why only the work status panel lists them

The usage page and the phone's popover could read the list too. They were asked for here, next to the limits a reset would restore
while the work is running; the other surfaces stay as they are until someone
needs the count there.

## Expanded Usage accounts

Web and Electron offer all accounts from the Usage header for a session on
this computer, and only when some provider holds two or more stored logins the
account read supports (`GET /api/quota/accounts/readable`, a count that reads
no provider, asked again on a credential catalog change). With one such login
or none the view would repeat compact Usage, so the header shows no toggle. A
paired machine refuses the account read at its route policy
(`nodes/policy.ts`), so its sessions keep compact Usage only. Compact stays the
default. With no compact rows, a separate action opens the account view so
parked-only accounts remain reachable. The toggle shows its pressed state in
the primary text colour, like the warming toggle, with no fill.

In the account view, a provider with a login the read supports lists those
logins; every other provider (an external Claude Agent login, API keys,
providers with no per-login read) keeps its compact group with its limit-reset
icons, and logins the read does not support are left out instead of listed as
unavailable. Until the first account read answers, every provider shows its
compact group. The provider pick, model rows, and used versus remaining display
stay shared with compact Usage, and so does each provider's remembered fold.
Compact polling and the reset list keep running in the account view, because it
shows compact groups too.

The account read starts when the expanded view and panel are visible, and runs
again on reopen, Refresh, or a credential catalog change. Folding or hiding the
panel stops client reads. An inventory failure keeps the last rows for that
runtime and provider selection. A failed account read keeps that account's last sample marked stale with its
original read time and the known reason in a keyboard-focusable tooltip. The
tooltip names the server's rate-limit deadline when reported. Refresh in the
header is the only retry action. An expired login opens the Accounts section
of its own provider without starting sign-in, changing selection, or refreshing
tokens, and first points the Providers settings target at the account's machine,
so an earlier pick of another machine in Settings cannot route the action there. If the provider is disabled, Settings jumps to its existing entry in
Disabled providers. Providers owns any available sign-in or replacement flow.

### Why the account view falls back to compact groups

Most providers have no per-login read, and Claude's external Claude Agent login
carries nothing that ties it to a reading. Listing those logins as "Account
usage unavailable" turned the view into a list of failures that hid the
readings compact Usage already had, the limit resets included.

VS Code retains its separate compact quota bridge. Hosted and native mobile
still omit Work Status Usage and keep their existing Usage page and popover.

## Actions

Rows that name something the app can already show are buttons:

| Row | Opens |
|---|---|
| Context | the context overview (`openContextOverview`), same destination as the rail's Context surface |
| Changes | working-tree diff (`openContextPanelTab`, `diffScope: 'working'`, no target path) |
| Branch | git surface (`openContextSurface(dir, 'git')`) |
| Pull request, Checks | The Tracker's branch tab (`openContextPanelTab(dir, { mode: 'pr' })`) |
| Subagent | that child session's chat tab, read-only |
| Subagents heading button | the Subagents panel (`openSubagentsPanel`) |
| Goal (row) | the composer's own `SessionGoalDialog` |
| Goal (pause/resume) | `setSessionGoalStatus(sessionId, directory, status)` |
| MCP switch | turns the server on or off in its config file (`useMcpStore.setEnabled`), or only in the running OpenCode while the MCP page's `mcpSwitchRuntimeOnly` checkbox is on; switching on a `needs_auth` server signs in instead |
| MCP status | the state doubles as the button: "Sign in" starts the server's OAuth sign-in under the row, "Failed" reconnects |
| Pinned (pin icon) | unpins the message |
| Pinned (text) | jumps the transcript to that message |

### Why a busy row remembers which control was pressed

An MCP server's switch and its Retry start the same work. The section keeps the
control that started it, so only that one shows the progress; a
`WorkStatusRowAction` keeps its label's room meanwhile.

### Why the MCP sign-in runs under its row

A `needs_auth` server cannot be connected into working order: `connect`
repeats the attempt that produced `needs_auth`. The row's Sign in, and its
switch turned on, mount the sign-in Settings uses (`McpOAuthSignIn` with
`autoStart` and no start button) under that row, in the section's directory.
Pointing at Settings instead was the alternative; it sent the user through
four screens for one button. The attempt's progress stays visible because the
browser tab can be blocked (it opens after an await), and a `code` attempt
needs a field to paste into.

The press is held as a request with its server, directory and a run number.
The request is live only while the section is unfolded and shows the
request's directory. Until its attempt starts, and once it fails, the server
must also still report `needs_auth`; a started attempt (`onActiveChange`)
keeps the request live whatever the status says until it completes or fails.
A sign-in from another machine writes the server's redirect first
(`packages/web/server/lib/opencode/mcp-oauth.js`) and OpenCode reports the
server `pending` while it reconnects; dropping the request then unmounted the
sign-in and cancelled the attempt the user was in. A request that stops being
live is dropped for good, and nothing starts again without a press. That
covers folding (which unmounts the sign-in and cancels an unfinished
attempt), a project switch, and a server that leaves `needs_auth` after the
attempt ended, so a later `needs_auth` never starts a sign-in on its own.
OpenCode's own reconnect once the credential is stored can move the server
out of `needs_auth` before the attempt reports back; the attempt still
finishes and reconnects its directory. One sign-in runs
at a time: a new press remounts it with a new run, which cancels the previous
attempt upstream, and an attempt that finishes late cannot end a newer one.
Unmounting the panel mid-attempt cancels the attempt, as leaving Settings
does; a sign-in already finished in the browser keeps its credential. When
the integration lookup gives up (its retries run out, or the server has no
OAuth method), the request is dropped and a toast points at Settings → MCP,
so a press never ends in silence.

### Project actions

The panel shows no project action; the header button runs or stops the shown
one. The project's own actions come first and auto-discovery last, so with
nothing picked the button offers the first configured action, or
auto-discovery when there is none. The pick is stored per runtime and project
(`lib/projectActionSelection.ts`) and survives remounts and restarts; a pick
that no longer names an action falls back to the first one. A running action
takes the button over an idle pick, and pressing it acts on the action it
shows, through the same shared-setup trust prompt as the menu.

Auto-discovery reuses a personal action when its name identifies a dev server or its command runs a conventional dev script. A shared action needs a matching script command as well as the same trust confirmation as choosing it from the menu: renaming an already trusted shared action does not change its trust hash. Arbitrary `start` substrings and unrelated `start:*` scripts must not launch through discovery.

`components/layout/ProjectActionsProvider` mounts one runner
(`useProjectActionsRunner`) in `MainLayout` for the project
`useProjectActionsContext` resolves. A managed
Chat resolves to none. A draft waiting for a new space has no actions until the
space runs, then runs them in the space (`useDraftRemoteTarget`). Three views read that runner through
`projectActionsRunnerContext`:

- the header's button (`HeaderProjectControls`): the shown action's
  run state as one icon, the preview globe while it serves a page, the action
  list on right click. It observes the run listing while mounted,
  so a run another client started never shows as Run;
- `ProjectActionsDialog`, opened by `open_project_actions` (`mod+alt+r`). It
  lists the actions with their state, opens with the button's action highlighted,
  and Enter picks the action and runs or stops it;
- the command palette's search-only "Run: name" / "Stop: name" entries and its
  "Project actions" entry.

The runner lives above the layout, so a run keeps its output watch (URL
auto-open, exit tracking) whatever is on screen. The server terminal listing
still runs only on demand: each view calls `useObserveProjectActionRuns` while
it is on screen. The shared observer lists once, then refreshes on terminal
lifecycle signals, control-stream connections, runtime switches and visibility,
focus or online recovery. Hidden/offline clients wait for recovery.

### Why events and not polling

The header is nearly always mounted, so a five-second listing loop generated
idle requests even when no action ran. Terminal create, exit, restart and removal
invalidate the list through the existing realtime control stream. A fresh list
on connection or visibility recovery also discovers runs started on another
client during a disconnect, while failed reads preserve the last known state.

The goal icon reproduces the **composer target button's** colour mapping, not
the goal strip's. The two disagree today — the strip paints `paused` muted and
`blocked` warning, the button paints them info and error — and the button is
where this panel's reader last saw the goal. Unifying them is a separate change.

Jumping to a message is a message-link request (`requestMessageFocus`,
`lib/router/messageFocus.ts`), the same one links and search use: the timeline
loads older history until the message is there and opens a collapsed turn
around it, so a pin far back in a long session is reachable. While older history
loads, the pin's row shows a spinner: `readMessageFocusInFlight` names the
message a request is still bringing to the screen, and the timeline marks it
shown (`markMessageFocusShown`) once it lands; settling or expiry clears it too.

Opening a subagent takes the same branch as the transcript's Task tool: an
embedded panel, mobile, or VS Code navigates to the session instead of nesting
a tab.

## Context sources

The plan the session works on and linked issues and change requests first,
then pinned knowledge, the skills the session loaded, memory, skills and MCP
counts.

The skill count uses the session directory's last confirmed OpenCode list,
excluding skills without descriptions, manual-only skills and denials from
integration, agent and session rules. Disk scans only populate the installed
catalog. A partial answer cannot replace a confirmed count.

### Skills the session loaded

One row per skill, in the order it first loaded, read from the session's
loaded history (`loadedSkills.ts`): completed `skill` tool calls, skills
attached to a prompt (`$name`, the user message's `skills`), and skill
activations (`role: "skill"`). A pending, running or failed call loaded
nothing. A later load of the same skill keeps the first one's place and adds
the folder an attached skill lacks. History the session has not paged in is not read, so a skill loaded
only there has no row. The Skills count below stays the number of skills the
session could load.

A row opens the skill's `SKILL.md` the way the transcript's Load Skill row
does: an editor tab in VS Code, the Files pane on the phone, the context panel
elsewhere. The file comes from the skills of the session's own directory, so
a worktree session opens its own copy. A built-in skill has no file, so it
opens in Settings > Skills on that skill, which shows OpenCode's text
read-only; in VS Code the Settings tab gets the skill in its navigation
request.

### Why the skills come from history and not from a server list

Every source is already in the loaded transcript, live through the same
events. A server read of the full history would add a route and a request per
session for skills the transcript already shows.

### The plan the session works on

A plan records the session it was sent to (Implement or Improve in the plan,
or an agent's `knowledge.save` with a `sessionId`), and its card in Project
knowledge opens that session. The row here is the way back: it lists every
plan of the session's project whose link names this session, with the plan's
step progress, and opens the plan in place in Project knowledge on desktop and
web (`openProjectKnowledgePlan`, the same request an agent's `knowledge.show`
makes) and full screen on the phone (`MobileAppActions.openPlan`). The plans
come from the project's knowledge store, refreshed through
`observeProjectContext` behind the background gate. A plan both linked and
pinned shows once, as the linked row with the pin as its leading control.
There is no unlink control: the plan's own card owns its link.

Agents are deliberately absent: an agent is who does the work, not material
loaded into the context. Tools are absent too — `Agent.tools` is a per-agent
override map rather than a registry, so its size would be a number that means
something other than "tools available".

### Linked issues and pull requests

Written by the flows that already attach a thread — sending a message with
issues, PRs or guest items attached in the composer, session creation from an
issue or PR in `NewWorktreeDialog`, and an agent calling the `openchamber`
tool's `session.link`. There is no manual "link this" control: attaching a
thread to the work *is* the act of linking it. A message's references are
written in one server operation (`sessionActions.addLinkedIssues`): each
operation sends the items to link, and the OpenChamber server decides the new
list from a fresh read inside the session's write queue, so a link an agent
made while the request was in flight survives it.

Detaching is a control on the row, not a side effect of another action. An
agent's link has no composer chip to dismiss once the message is sent, so
without a control here it would be permanent unless session metadata were
edited by hand. Each linked row carries a close control in its trailing value
slot, the place row actions already occupy, with the pinned rows' hover and
disabled styling; those pins are the behavioural precedent — the panel that
shows what is attached can detach it — not the visual one. Pressing it sends
the removal through the same server operation (`setLinkedIssue(…, false)`) the
attach flows use — one writer for the list, so a link cannot be dropped by a
path that does not know the others. An agent removes a link with the
`openchamber` tool's `session.unlink`, which runs the same list transform on
the server (`packages/web/server/lib/openchamber-sessions/session-link.js`).
A failed removal reports `chat.workStatus.linkedIssues.unlinkFailed` rather than
leaving the row looking removed.

Before the close control sits a copy-link control. It shows on hover or focus
inside the row, and always on a coarse pointer, which has no hover: at rest a
row keeps one action. A check replaces its icon after a copy, announced through
a live region. Only a failure opens a toast.

### Why the copy control takes no space at rest and not a reserved slot

A slot kept for it cut every linked title short by an icon's width, though the
control is used now and then. It lies over the end of the title, which fades
out under it while the row is hovered or has keyboard focus, so the title is
full width at rest and nothing in the row moves. A coarse pointer sees it all
the time, so there it takes its own place in the row.

Stored in session metadata as a **snapshot** (`lib/linkedIssues.ts`, namespace
`openchamber.linked_issues`), persisted through the same server-owned metadata
store as pinned messages. Number, title, url, author and avatar only — the
body,
comments and state belong to their provider, and mirroring them would mean
owning their staleness. The stored title can drift; that is the price of a
store that never needs refreshing. A repository row opens its link in the
Tracker. Its live colour comes from the same repository thread the sidebar
follows (`getRepositoryThreadRef`, `repositoryThread`), whatever the provider,
and the heading speaks a provider's word for change requests only when every
attached change shares it, else pull requests. Repository rows share compact
status labels with session and group references, leaving more room for titles.
A tracker row (a Linear issue) wears its tracker's mark and, once the server
follows it, the tracker's own state name in the colour of its category
(`getTrackerItemStateLook`). It opens
as a Tracker tab beside the chat on desktop and web, on the issues and PRs
board on the phone, and in the browser otherwise (VS Code, a tracker the
server does not serve, or one that is disconnected).

Writes happen **after** the send promise resolves and are deliberately
swallowed on failure: the message went out, and a missing bookkeeping entry
must not surface as a send error.

The entry id comes from the thread URL rather than a separate owner/repo pair,
because every attach flow has the URL and only some carry the repo separately.
Issues and pull requests share one id shape, since they share a numbering space
per repository.

## Loading data the header used to own

These readouts had no loader of their own and appeared only after the user
opened the header's MCP or rate-limit dropdown (both since removed):

- **MCP** — the panel's MCP section calls `ensureFresh` on mount, so it no
  longer depends on that dropdown.
- **Usage** — `useQuotaAutoRefresh` owns the initial fetch and the shared
  three-minute refresh while a quota readout is shown. The panel passes its
  visibility through the section list, so retained closing content does no work.
- **Skills** — `loadSkills()` ran only when the composer's slash autocomplete
  opened, so the context-sources count was whatever happened to be cached. The
  section loads them itself, keyed on the directory, since skills are
  discovered relative to the active project. It does not wrap the call in
  `runBackgroundNetworkTask`: the store already gates its own fetch.

Usage waits for the instance to say it is initialised. Quota providers report
themselves as configured only once the instance can read their credentials,
which on a remote instance is not true when the UI mounts — a fetch fired at
mount gets "nothing configured" for every provider, and since each one then has
a result, nothing asks again until the three-minute refresh. That is why Usage
could stay missing from the panel until Settings -> Usage forced a fresh fetch.
`useQuotaStore.ensureLoadedForRuntime` owns the readiness rule and runtime
bookkeeping. `useQuotaAutoRefresh` applies the shared 15-second opening freshness
window and suspends demand while the document or native window is hidden. The
store documentation defines the refresh contract for all quota readouts.

The visible panel's initial quota load uses the background gate's active-session
priority. It runs ahead of queued metadata reads while keeping the same network
concurrency limit and instance-readiness rule.

### These readouts belong to the connected instance

Same-origin web pages and Electron's Vite proxy initialize a runtime identity
even when the API base is empty. Requests stay relative to the page origin.
Electron dev uses `local`; hosted pages use their HTTP origin. Without this,
the quota loader treats a working proxy as a transient disconnected runtime
and skips the initial load.

Quotas, MCP status, skills, agent memory and the tracker and source-control logins are all
served by whichever OpenChamber instance is connected, and each was cached
globally or by directory alone — which two instances can share. A switch left
the previous instance's answers on screen, and its tracker login usable against
a runtime that has no such tracker. The tracker list itself is per runtime
too (`lib/trackers/registry.ts`). `apps/runtimeEndpointReset.ts` now drops all of
them, each store guarding its own in-flight requests with a generation so a
response for the previous instance cannot land in the new one. The MCP and
skills effects take `isConnected` as a dependency — not a gate — because
`directory` alone does not change when both instances hold the same path.

The panel now performs these itself, silently and through the
background-network gate, so it cannot compete with chat bootstrap traffic for
sockets. Usage additionally provides an explicit refresh action in its section
header. A panel that reports a subsystem's state cannot depend on an unrelated
component having been mounted or opened.

The repository section follows the same ownership rule. It subscribes directly
to `sessionEvents` Git refresh hints and refreshes its directory's shared Git
cache, rather than relying on the composer's former changed-files row or on the
Git context surface being opened first.

## Persisted panel state

Expanded sections and the scroll offset (`workStatusScrollTop`) live in the
device-local persisted `useUIStore`. `workStatusExpandedSections` keeps section
choices by stable id and provider choices as `usage:provider:<providerId>`,
separate from the top-level `usage` choice. The content can unmount when the
context panel opens, so component state would lose the user's arrangement.

The scroll offset is restored in the scroller's callback ref, at the moment it
attaches, and read through `useUIStore.getState()` rather than a subscription —
subscribing would fight the user mid-scroll. Writes are coalesced to one per
animation frame.

## Not implemented yet

- Test/build/dev-server status and LSP diagnostics — a separate track. Note
  that `state.lsp` already exists in the sync state.

## Session media

Context sources sums the distinct image and video counts while Media is collapsed. It keeps the last answer for the 50 latest sessions during refresh. If other sources already establish the section's presence, opening Context sources starts that read. Only the expanded grid pages through the index. OpenCode 2.6 applies `distinct` before reversing the order, so the grid deduplicates descending results by key to keep the newest message link. When a reply links a temporary video, the tile keeps that reply as its message link and uses the generated entry with the same file key for playback. A missing or disabled index never triggers a transcript scan.

Visible image cells load previews in the background. The image viewer snapshots only the images, and the video player keeps the clip it opened with, so new media in the session does not restart playback. Video tiles use a play icon and the indexed `durationMs` when available. Opening one mounts the same player as expanding a completed `generate_video` notice. Files stream from the runtime's authenticated raw URL. For a file outside the workspace, the player first asks the grant route in `packages/web/server/lib/markdown-image-grants/`, which checks the path against the message that saved it. OpenCode drops a video job's record 24 hours after it finishes, so the job blob is only a fallback for a file the server cannot read or the player fails to open. A job can save several clips; the notice text gives each one its position among the job's blobs. OpenCode leaves deleted blobs out of the job, so the fallback refuses a job with fewer blobs than saved clips. The URL token lasts a minute, so a later playback error reloads the URL and resumes at the same position.

Relay and Capacitor connections that cannot use asset URLs fetch the file into memory, with the same 50 MiB limit as other in-memory previews. VS Code's webview policy blocks blob playback, so it reads nothing. A clip that cannot play shows a note and its saved path. Closing the player aborts pending reads and releases its object URL. Both kinds use the indexed message ID for Go to message.
