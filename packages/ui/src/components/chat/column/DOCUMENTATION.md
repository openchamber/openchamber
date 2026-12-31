# Chat column

The strip and panel share the digest by metadata identity and the reply history
by immutable message array. A usage update can replace all metadata. Reuse the
previous digest only when the visible cards still match: answers and dismissals
can change them without changing the digest timestamp.
Only confirmed tail inserts and changes to unrelated
roles carry that history forward. A replacement, prepend or rewind rebuilds it.
Overview combines live signals in one read window. Brief shows the lead's
direction as read-only Markdown. It rereads `lead.readBrief` on a file change
for that session and on reconnect. Strategic review uses the same read-only
document view beside Brief on wide and narrow panels. Its link appears when
the switch is on or a review was saved. VS Code hides both documents and the
switch. Only the open review reads `lead.readReview` for the last saved
recommendations, model and sources. A failed attempt leaves the previous
review readable. The page and settings share the failure or missing brief
message. A cited worker opens like a session on the board. Squad refresh includes the
selected task, while opening a task alone uses the single-key read. Pages in
one squad share the mounted queue. Each visit still has its own scroll offset
and disclosures. A background read leaves the rows in place: an in-flow
spinner above an existing list moves the whole viewport on every revision.
Team messages are append-only. A matching queue message count lets the open
list reuse its messages while still taking updated titles from the queue.

## Ownership

The column binds one shown session to its transcript, composer, navigation, loading state, and work-status placement. The sync layer owns session records and history loading; the timeline controller and scroll hook own row navigation and viewport positioning. Composer state owns inset calculation and publication, and the layout right slot owns the shared width animation for work status and the context panel.

## Invariants

- A squad page has its progress, four tabs that switch in place (tasks,
  dependencies, timeline, team messages) and a task list: blocked, working,
  queued, then finished work folded. A passed check or a queued check on an older server without queue reasons is a
  note on the task it checks; any other check keeps its own row (`squadList.ts`).
  The server supplies titles for both new and existing squads and tasks.
  Older servers can omit them. The tabs then use a neutral localized label.
  Queued rows show the scheduler's reasons, including the task or decision
  they need. Changes in another active squad can change these reasons.
  The coordinator stays out of the task list and progress counts. The done count measures
  execution. Only a reported outcome indicates success or findings.
- A task page reads status, open question, result, then finding titles. Finding
  text, evidence, progress, decisions, instructions and technical details open
  on demand. Instructions start open while there is no result yet. A question
  shows only while the task is blocked or once it has an answer. The rows of
  the list, the tasks page, the graph and the sidebar share one status mark
  (`squadStatus.ts`).
- A session opened from Overview, a squad, a source or a link in their text opens as a tab of the side
  panel, so the lead's chat stays open (`openLeadSession.ts`). Where the panel is
  a dialog or a drawer (phone, mini chat, detached window, VS Code) it opens as
  the main chat. So does a session whose folder cannot be read or that moved to
  another machine, because that path follows the move.
- From 680px `LeadSidebar` lists Overview, Brief, Strategic review when available, every squad and the tasks
  of the open squad while one of them is shown. It replaces Back. The sidebar and
  the page read one queue, which `LeadScope` holds.
- Only an open squad reads its queue. A selected task reads instructions,
  attempts and evidence metadata. Messages and file contents are separate
  user reads. Closing a view cancels its request. Session links preserve the
  machine of each attempt. The time chart uses recorded intervals only.

- Session ID and directory travel together through deferred selection so timeline keys, subscriptions, and loader targets always refer to the same session. The live selection updates the sidebar, URL, and tab before the interruptible transcript transition finishes; a transition a live stream keeps interrupting is forced after 300 ms (`sync/DOCUMENTATION.md`, "Session switch commit").
- A pinned column navigates locally and resets only when its owner supplies a different origin. Its timeline dialog is local; the main column uses app state so the global shortcut can open it. Returning to a parent is hidden at the pinned origin because that parent is already in the main chat, but remains available in deeper subtasks.
- Mobile message selections use a controller owned by their column so quoted comments reach that column's composer.
- A pinned session demands bootstrap for its own directory because app bootstrap covers only the current directory and globally selected session. History retention follows the actually rendered session through the deferred switch until commit.
- Automatic draft opening reads the live selection and rechecks the store inside the effect because routing or effect replay can select a session after render. The automatic flag preserves the persisted last-session pointer used by cold-launch restore.
- Archived space sessions are read-only, with execution also refused by the server. A new draft can still inherit the archive directory before sending, so archive read-only state requires a session ID.
- Read-only chats keep permission and form docks answerable even though they do not show `ChatInput`. Parent and child views share those requests, so answering in either clears both; a running subagent also remains stoppable.
- On a phone a read-only chat ends in a line over the full width and, below it, a lock, the agent and the model over the sentence that says why nobody can write, and Move or Stop by the same rules as the banner elsewhere (`ReadOnlyPhoneNotice`). It has the closed message box's room below and Stop where that box has it. Without a known agent and model only the sentence shows, at the size of the names. A sentence that needs more than two lines beside an action takes the full width, and the action goes below; `readOnlyPhoneNotice.css` decides that without measuring. While offline the reason Stop is off has a line of its own. The names, the sentence and Stop all belong to the column's session, also while a tap on another chat already shows that chat's transcript.
- A tap on the names opens a window above the line (`SessionDetails`): the agent, the model and its effort in full, the project and the branch, the machine when the session runs on another one, when the session started, and how long its turn runs or its last turn took. Everything beyond the names is read, and the time ticks, only while the window is open. A turn counts as running as in the sessions list, so also while the session itself is idle and a subagent or background work of its own goes on; Stop follows the session's own status. A last turn nobody measured, as after a restart, takes its time from the loaded messages, rounded to seconds like the footer under the reply. VoiceOver stops at every hidden label inside a line, so the branch's and the machine's lines are spoken as one text (`spoken`). The window closes on its cross, a second tap on the names, a tap anywhere else, the rest of the bottom included, Escape, Android Back, which does nothing else then, and a switch to another chat. It comes after the names in the DOM, so a screen reader reaches it next. It takes the activity card's limit in height, so it scrolls below the parent's row. The activity row holds which of the two is open: opening one closes the other. A card the window replaces leaves without its fade, or it would show through the window. The same row says that the bottom names the model, and the status chip and the button back to the end leave it out (`useModelNamedBelow`).
- Side panels, tablets, desktop, Mini Chat and VS Code show `ReadOnlyPromptBanner`.
- On a phone the notice and the session activity share one `.oc-mobile-composer`, as in the composer's form, so the native keyboard moves the pill and its card together with the line. That element is not positioned: the pill stands on the slot's top edge, above a connection notice or a voice conversation's row.
- A dictation started in the column's composer survives opening a session that cannot be prompted. While the recording runs, transcribes or waits after a failure, `ComposerSlot` keeps `ChatInput` mounted and hidden, and the read-only row (on a phone a row under the line) shows the recording with the same controls a panel field shows (`DictationStatusControls`). Finishing there acts like the overlay's check: the transcript goes to the draft the recording started in. While hidden, Enter and the dictation shortcut confirm as insert even with auto-send on, because the session on screen may be the recording's own session that just became read-only (an archived space, a removed folder). The composer is unmounted once the recording ends. Message selection in a read-only chat shows the same recording in its bar (`../messageSelection/DOCUMENTATION.md`).
- Prompt ownership selects metadata, parent and directory from the live session, falling back to the global record when the selected directory has no live record. Streamed timestamps do not change prompt ownership. Cross-worktree workers can read their transcript through the parent's directory; they stay read-only until Take over removes their operator-child metadata, regardless of the subagent prompting setting.
- Blocking requests cover the current session and descendant subagents. Unrelated sessions in the directory cannot block this column.
- Once the directory status snapshot arrives, an absent session status means idle because stopping OpenCode can leave an incomplete persisted turn. Before authoritative status arrives, the incomplete-turn fallback uses the last conversation message because synthetic, skill, shell, and switch records can follow it.
- Part-update suspension applies only to the streaming message while no page waits for the user. Only the live tail overlays suspended parts, so waiting pages and opened Activity rows need current record parts.
- A failed initial history load shows its error and retry even if live notices already arrived. Partial records cannot hide an unresolved transcript's load failure.
- The column resolves subagent reports from all loaded records, even in a lead's Chat view. That view hides background reports and calls, so resolving from visible rows would lose the launch result and let its Stop act on later work. Each retained transcript carries its own launch reports into its tool rows. In Activity a report after an answer opens a turn. During work a report finishes the launch row or, after child reuse, appears as a session report inside the step. Commands launched from reply code blocks stay in those blocks.
- History trimming reacts to both turn starts and ends because queued prompts and agent loops can immediately start another turn. Its delay exceeds the send and turn-end glide windows; prepending history does not rearm it, and a reader away from the end retains history across columns.
- Loading older history releases live follow before prepending so content growth cannot pull the reader back to the end. Short, non-scrollable histories remain manually pageable, and hash navigation releases follow while its handler owns positioning.
- Linked-message probing precedes history traversal to avoid paging through a session for a nonexistent target. Only a 404 establishes absence; other failures leave existence unknown.
- Work-status readouts follow a draft's pending worktree or directory override so they describe where the draft runs. Pinned columns leave app-wide work-status flags to the main chat, which clears them on unmount so the header can restore its own readouts.
- Every lead has a single strip below the header, even without children or a digest. It reads its session through `useShownSession`, like the rows above the input, so it comes and leaves in the same frame as the chat. Open overview opens the context panel on web and desktop, or the Overview tab in the mobile workspace drawer. Mini Chat, VS Code and the main window with a detached panel use a dialog. VS Code has no control route, so its dialog says the board is not available there, hides the brief and the lead's settings, and keeps what needs the user, suggestions and direct agents. Its badge is `useNeedsYou`. Chat and Activity at the end select the transcript view. The strip never expands. The existing Subagents route opens Overview for leads and the original Subagents panel for other sessions.
- The phone and tablet app shows a pinned row under the header, after the lead strip (`PinnedRow`). It mounts only in the main column inside the mobile app (`MobileWorkspaceContext` is defined), for a session or an open draft: a narrow desktop window, VS Code, Mini Chat and a secondary column have none. It holds the session's pinned messages and the notes and plans pinned to it by id (`pinnedRowItems.ts`): messages in transcript order, then notes, then plans. A message leaves once the server said it is gone (its single-message read answered not found) or a staged revert cut it off; a read that failed or is still running keeps it. A note shows when it was written by hand or taken from this chat. A note taken from another chat, a note whose origin the server did not report, and the text copies of a session on another machine stay in Work status; on a draft every note taken from a chat does.
- The row asks the server only for what the chat has. Pinned message ids and knowledge pins come from the session record, through selectors that keep only those values. The pinned notes and plans are read only when the record holds some pinned by id, and a record not known yet counts as unknown, never as nothing pinned. One message is read for the closed line and the rest when the sheet opens. A label still being read draws a placeholder; the neutral "Pinned message" name is for a read that settled without text.
- One row instance belongs to one chat on one host, so a switch closes the sheet and shows nothing of the previous chat. A draft and the session its first message creates share an instance, and the draft's items stay until the created session's own pins are known. The sheet's list mounts only while open, so each opening starts with nothing pending.
- On a phone a lead chat has one strip, not two: `ColumnStrips` gives the pinned row a slot beside Open overview, and the row draws itself there as a pin with the number of items. It opens the same sheet. The row is portalled into the slot so its instance, with an open sheet and a draft's items, survives the strip coming and going. Chats without a lead strip, tablets and read-only chats keep the full row.
- On a phone the way back to the parent is a row of its own above the lead strip and the pinned row (`ReturnToParentButton`): the arrow and the parent's title on one line, and the whole row is the button. It takes its start and widths from the phone's header (`.oc-header-row`), so the arrow stands under the header's first icon and the parent's title under the chat's own. It shows in every chat with a parent, writable ones included. A chat names its parent before the parent's record is there, so the row stands from the start with the word Parent, off until the record comes, and nothing below it moves. Once the session list has loaded without the parent, or failed to load, there is no row. It reads its session through `useShownSession`, as the lead strip does, so it comes and leaves in the same frame as the chat, and Android Back goes to the same parent. Elsewhere, and in a side panel on a phone, a button floats over the transcript's top start corner. Both register Android Back. A child is never a lead, so the row meets a lead strip only while a tap on a lead waits for its chat.
- These rows take their height from `chatStrip.ts`, and the session activity card ends below the lowest of them (`useMobileAutocompleteMaxHeight`). The chat search bar is drawn over the strips' end, as it was over the lead strip; closing it uncovers them.
- A tap on a pinned message asks for the ordinary link focus. In a lead's Chat view that focus can find the message loaded and not drawn; the column then switches to Activity and asks again. Only a request that carries `showHidden` does this: the row's and the one "From chat" on a note makes. Any other message link reports the message as not found.
- The Lead Conversation projection keeps compaction records at their original positions with their lifecycle, summary, model attribution and failure fields intact. Compaction does not change whether subsequent assistant work belongs to the human or background run, and unpublished background replies remain filtered.
- Overview reads top down in one column: the summary, notices, what needs the user, stuck work, In progress and folded Done. In progress combines squads, direct agents and workflow runs, problems first then newest first. The sidebar uses the same squad order. Done itemizes squads, completed tasks out of all tasks, agents and runs. Its agents have a separate disclosure. Suggestions, brief, decisions and one line of spend follow. A row has a title, a plain state and a time. Model, attempts, tokens and the worker's own text are on the task's page. A squad is one row that opens its tasks, stuck squads first; its rows come from `lead.overview`, the rest from `lead.boardView`.
- `useNeedsYou` is the one count behind the strip, the rail badge and the panel: open questions in the lead's own digest plus workflow runs, its own and its operator children's, that wait for an approval or an answer, plus every session below the lead at any depth that waits for a permission or an answer to its own form, one per session. Those sessions come from the live request index, and their rows only open the session. `LeadBoard` drops them from its sections at once, before the next read. A lead decision alone stays in progress. Only a failure, stall, silent machine or correction limit belongs in Stuck. A linked question names its squad and counts as waiting there.
- `useLeadBoard` reads `lead.boardView` while Overview or the lead's Subagents section is visible, on `useLeadOverview`'s signals and never on a timer of its own. Reads are at least 3 s apart, or 20 times the last read when that is longer, up to 30 s. Show more, a retry and a change in which sessions wait for the user read at once. A session the server lists in `asks` that this client did not see waiting becomes a notice, unless it was answered here in the last 90 seconds: the server can hold its mark for up to a minute after the answer. The notice has a link. A failed read keeps the last board and says how old it is.
- While a source is `unread`, the board is not `complete`, or workflow runs could not be read, a notice says so and the panel never says there is no work.
- Question cards behave the same wherever they are drawn. The title opens the question's background and option effects. A pick and a note travel together, and a note alone is an answer. Decided cards fold with Change until sent. Drafts live outside the panel, keyed by runtime and session, so closing it or looking at an agent keeps the user's work.
- Overview, Subagents and Recap share one `useOverview` reader per runtime, directory and lead. Subagents and Overview also share one board reader.
  Only a visible Overview page or expanded Recap can request generation.
  Showing the summary checks for updates. Hiding it leaves the shared
  reader subscribed without triggering a read.
  Other pages can read squad and strategy data without generating a summary.
  `useOverview` reads `lead.overview` only while visible and sends the active UI
  locale on Overview reads, refreshes and strategy updates. A locale change
  re-reads the panel so the server can mark a summary in the previous language
  outdated. Keep the last successful summary and its generation time first until a new one replaces it for the same lead. Pending updates, cooldowns and failures do not move it. Before the first summary the panel starts with the board unless generation failed. A failed refresh shows a note below any previous text. A running generation hides the note even if joining failed. When the Small Model is unavailable, local leads link to its settings. Remote leads name the machine or space instead. Task pages and Activity retain reports. `lead.refreshOverview` joins running work or starts at the server's retry deadline. After failure, a local settings or config change asks the server to recheck the choice immediately. The server owns the cooldown and the per-lead strategic review switch. Only decision history pages with `nextBefore`.
- Overview, Brief, squad details, answers and appearance pass the lead's directory to `runtimeFetch`. It attaches a routing header for a lead on a paired machine or in an isolated space. Local leads keep their existing request path. VS Code requests none of them.
- Choices stay local until the reply goes out as one synthetic input with `openchamberLeadAnswer` metadata, `{ answers: [{ id?, question, answer?, note? }], suggestions }`, where `question` is the card's title; messages from before notes hold `{ question, answer }` answers, and the oldest a single `{ question, answer }`. The reply wakes the lead and shows in the transcript as a notice. It goes out on the last choice (below) or on Send for whatever is staged, a typed note on an undecided card included; a typed note never sends by itself. The text tells the lead each answer by title, that accepted suggestions join its queue behind the work in progress, and that answered questions left the queue.
- An answered question leaves the queue. Before the reply is sent, `sendLeadReply` asks the server to record the revisions it answers (`lead.answer` with `add`, keys `<id>@<at>`), and takes them back out (`remove`) when the send fails, so a failed reply leaves its cards in the queue; a failed record stops the send. VS Code has no route for that record and sends without it: the loaded reply's metadata hides the cards. `getLeadDigest` hides a question only when its own `<id>@<at>` is in `lead.answered`, on every client; a card the lead asks again gets a new `at` and shows. Each answer in the reply carries its card's `at`, so until the record reaches this client the revisions it sent and the loaded replies hide the same cards: by `<id>@<at>` for a reply with `at`, and by id or title only for older replies sent since the digest's `updatedAt`. Declined suggestions go into `lead.dismissed` as a merge patch of that key only, one write per session at a time (`patchLead`).
- The draft (picks, notes, an open note field, what was sent) is kept per card revision (`<id>@<at>`) and per suggestion text (`leadDigestDraft.ts`). A digest write that leaves an item as it was keeps what the user staged for it; an item that changes or leaves loses its part of the draft. While a reply is being sent the draft is not trimmed, because the recorded answers hide their cards before the send finishes and a failed send brings them back with their picks.
- The click that decides the last open question (a pick or a note-only answer) and the last open suggestion sends the reply, the same rule a chat UI block follows. A note typed before the pick goes with it; a note wanted after a pick is added through Change.
- `lib/sessionLead.ts` ignores historical `news` because Overview summarizes the board, decisions, published replies and open questions automatically. Each legacy `needsYou` question becomes a card titled with its text and the id `q-` plus the FNV-1a hash of that text in base 36. Each `now` line becomes track `s-<n>` counted from 1. The server derives the same ids, so `lead.answered` matches on both sides.

- Only the bottom of the transcript fades under the composer. Dragging the overlay scrollbar transfers ownership from automatic follow to the reader.
- `ChatTranscriptContext` marks the main transcript as eligible for settled assistant table expansion. Each table finds its own nearest chat scroller in the DOM, so retained timelines never measure against the currently selected session's scroller. Pinned columns mount the same viewport with the context off, so their tables keep the message-width layout and controls; the context is also absent from Btw transcripts and other Markdown surfaces.

## Decisions

### Why the pinned row hides a note of unknown origin and does not show it

A note taken from another chat pinned here would read as part of this chat. The server reports each pinned note's origin, with an explicit none; an older server reports nothing, and the row cannot tell that note from one taken elsewhere. Showing it would put another chat's note in the row on every phone talking to an older server, so it stays in Work status, where every pin shows.

### Why a reveal switches a lead to Activity after the miss and not before

Whether the Chat view draws a message is known only for loaded history: the projection decides it from the inputs around the message. A pinned message is often older than what is loaded. The link focus already loads history up to its target, so the column waits for it to report the message loaded and not drawn, then shows Activity and asks again. Switching first would need the same history walk twice.

### Why a lead filters inputs before turn projection

The history and streaming projections attach reports to steps and fold earlier answers. A report during the user's turn must not hide that answer, and a later autonomous answer must not replace it. `leadConversation` reads ordered input metadata before either pass. The transcript store, request state and session status keep the full history. Activity shows that history in the same viewport. Neither view fetches or displays a separate Watch report list above the transcript. Conversation history keeps paging until it reaches a human exchange or the end, even when the latest pages only contain prompts from other sessions.

### Why the digest sends one reply and not one message per click

A message per answer woke the lead once per click and each wake read as a new instruction, so an accepted suggestion interrupted the work in progress. One reply gives the lead every answer at once, with accepted work framed as queued.

### Why the UI writes answered question ids to metadata and not only the reply message

The reply message tells the lead; it does not tell the other clients, and a client that has not loaded that part of the transcript would keep offering the card. `lead.answered` rides the session record every client already has, so the card leaves everywhere at once and stays gone after a reload, without waiting for the lead to rewrite its digest.

If the stage or send response is lost, the client reconciles the original message ID on the lead's server. If a paired machine or an isolated space cannot answer that check, the window retries it when that machine's or space's control stream, or the hub stream, connects again.

### Why `about` is folded and not shown on the card

`about` is background for a reader who has forgotten the context, up to 800 characters. Showing it on every card pushes the second question out of view. One click on the title opens it in place.

### Why the compact draft label wraps with its trailing text

The heading takes its width from the padded column so a long project name cannot widen it. The name wraps in its own box. Punctuation right after the name, such as the `?` in `{project}?` or the comma in `{project}, bevor das Jahr endet?`, shares that box and stays with the last character even when the name has no spaces; the words after it follow the box as ordinary text. The box keeps one line and clips during its width animation so the heading does not gain extra lines at intermediate widths, which is why words after the name stay outside it. A wrapped name can make the heading taller than a short draft area, so the column scrolls and centers only while its content fits.

### Why prompt ownership also reads the global record

A cross-worktree worker can load its transcript through its parent's directory without joining that directory's session list. The global record already carries its ownership metadata, so a missing live record cannot expose an editable composer.

The lead header has a single title and the strategic review settings popover.

### Why Overview and Brief listen for the machine's or space's control stream

A machine or an isolated space sends Overview changes on its control stream. That connection can drop while the host's stream to the window stays open, so a visible Overview or Brief re-reads when `node-queue-stream` names its own machine or `space-queue-stream` its own space.

### Why the Overview scroller is a block and not a flex column

On touch screens `mobile.css` gives every `.flex.flex-col` `min-height: 0`. Flex items in a height-limited sheet shrink below their text and overlap. In a block the sections keep their full height and only the scroller scrolls.

### Why hold the previous transcript and not immediately show a skeleton

A bounded hold avoids a skeleton flash between conversations while an uncached session loads. It ends when the target is renderable or the hold expires, and applies only when a previous session is visible and the target is not a newly materialized draft.

The skeleton and the load-error card show for a session with no rows whether or not the agent is running. The history read is independent of the turn, and a busy session whose transcript has not loaded otherwise renders an empty body with no way to retry (#7337). Once a busy session has live rows, a failed history read leaves them on screen; the error card replaces rows only while the session is idle.

### Why close search during render and not in a passive effect

Search results belong to the session that opened them. Synchronous closure prevents a commit from focusing an old hit under a new session ID and producing a false missing-message notice.

### Why route search by focus and not a global chat shortcut

The focused editor retains its own search; an unfocused page routes the shortcut to the last pressed chat column. Disabled search leaves the shortcut alone, and VS Code skips chat search because it has no OpenChamber server index.

### Why share the reply's speech key and not create an automatic-reading key

Automatic speech uses the reply message ID so its message button shows playback and can stop it. Busy and retry status keep the automatic-reading baseline active during permission waits even when `sessionIsWorking` pauses; pinned columns do not start automatic speech.

### Voice conversations

The primary column keeps the voice session live while the user looks at files, diffs or another chat. A background conversation retains its own history, activity, permissions, forms and reply stream. Only the explicit transfer action changes the recipient, between turns. A new chat adopts the session ID minted for its first voice turn. Leaving an unsubmitted draft or switching runtimes ends capture. Permissions and forms in the voice session pause capture. Only Stop agent aborts work.

Voice turns send plain prompts with a per-turn synthetic style instruction and use steering during work. They bypass draft submission, including its attachments and goal. Both foreground and background columns feed the voice session the same transcript as the selected view. Lead Chat exposes direct replies and published results, while Activity includes background steps. Switching to Chat drops hidden speech by matching the actual text parts, since a visible card can share a message ID with hidden text. Local synthesis can prepare the first sentence during streaming.

### Why retain timelines by session ID and not the full session key

The directory can settle after opening, so caching by the full key can retain a second hidden copy of the same session. The list still remounts on a full-key change. Electron keeps the visible timeline, hidden timelines with live session or background activity, and the three most recent idle ones for five minutes. Rebuilding an idle timeline on every return took most of a switch between two leads; the limits bound the memory. The history cache and the reading position are separate from the mounted timeline. Mobile retains one timeline per column; other surfaces still reuse recent timelines.

### Why transcript eligibility uses context and geometry follows the table

The context marks only the main transcript. A table reads the nearest chat scroller that contains it, so a retained timeline cannot borrow the active session's viewport through a shared ref.

### Why keep a fixed history header and not toggle its slot

The load-older button toggles inside a permanently reserved header. Changing the height above the rows shifts an end-pinned transcript during sends and reverts.

### Why reserve composer space in the footer and not add list overlay height

The footer reserves the floating composer, its gap, and docked panels so the last line stays readable. Passing additional composer overlay height to the list double-counts that space; while working, the footer also covers the full composer height because the status row and live fade occupy its growth allowance.

### Why publish insets to readers and not through column state or inheritance

Resize observers write `--chat-composer-inset` and `--chat-composer-tail-inset` directly to registered readers so composer growth resizes the footer without rerendering the timeline or restyling every transcript descendant. The list's footer observer then accounts for the new height.

### Why observe the slot node and not only component mount

The session gate can mount the composer slot after the first commit. Node-based observation attaches when the element actually exists.

### Why learn resting height from the natural composer and not transient content

Read-only banners, the phone's read-only line, mobile comment composers, and morph-pinned inline heights cannot establish the resting height. Their shorter measurements can otherwise leave the natural composer permanently classified as grown.

### Why anchor composer riders together and not position them independently

A shared zero-height anchor on the slot's top edge makes the status row and scroll button follow keyboard movement and the mobile pill morph without jumps. The status row shares the pill's column and distance from the input; its glass chip lives inside `StatusRow` because the size-container root cannot shrink-wrap. The riders also hold `StatusRuler`, an unseen line whose widths decide how the status and the session activity pill share the row (*How the row above the input shares its width* in `../composer/DOCUMENTATION.md`).

### Why reserve status height before measurement and not only after it appears

A fixed minimum reserve keeps the transcript end stationary when the status row appears a commit after opening. Measurement only extends that reserve and includes the external 8 px margin that the node's box omits. Touch layouts reserve more because their status chip is 38 px high.

### Why a hidden desktop timeline is only clipped

A retained timeline returns in the frame of the press only if it is already laid out. `display: none`, which React puts on a hidden `Activity`, drops the layout of thousands of nodes. `RetainedTranscriptBox` (with `useKeptLayout`) therefore clips the entry away and takes React's inline `display: none !important` off the entry and off every portal inside it. It does so in an insertion effect, before any layout effect can read the page, and then keeps React from setting it on that node again: one read in between rebuilt the whole timeline and its accessibility nodes. Leaving the portals hidden made the timeline shorter, and the text jumped by the height of its code blocks once the column caught up. The reveal gate does not hide a timeline the press already showed (`data-previewed`).

`content-visibility: hidden` would also skip style, layout and animations, but with an accessibility client attached (a screen reader, or launchers and window managers on macOS) changing it, `inert` or `aria-hidden` serializes the whole timeline again: 260 to 400 ms for 1300 elements at CPU throttle 4, against 3 ms for the clip or `aria-busy` on the box. `useWithdrawnChat` therefore depends on who pressed:

- With the pointer or an app shortcut, the timeline being left is clipped and marked `aria-busy`, and stays in the tree, so going back changes nothing there. It gets `aria-hidden` after 30 seconds, once the reader has not touched the app for a second. A timeline that returns from that state loses `aria-hidden` in the first calm moment after 300 ms, within 3 seconds at most, or at once when focus enters it.
- A press without the pointer (Enter on a row, or a screen reader's press, both a click with `detail` 0) changes `aria-hidden` of both timelines in the same frame.

A hidden timeline is out of reach at once in either case: the clip takes no clicks, focus inside it is dropped, and it turns `inert` right before a key that would reach its text (Tab, select all, find in page). A drag or the Edit menu can still select across it, so a copy whose selection spans it first gives it `user-select: none`. Doing that when a selection starts would restyle every hidden timeline. `inert` is not set earlier because it also restyles every element. After three seconds a hidden timeline gets a fixed width, so resizing a panel does not lay it out, and its animations pause.

A press shows a retained timeline before its column opens, in the place the column would give it. Three cases:

- Nothing happened in the session since the reader left it. The timeline shows as it is.
- The session wrote something. A hidden `Activity` runs no layout or passive effects, so `useTranscriptUpkeep` renders the latest messages into it every 1.5 s while its record is behind, for the four most recent timelines. An insertion effect, which still runs there, queues the rows for idle time (`useHiddenRows`), and `placeOnEntry` puts the timeline at an unread reply, the remembered place or the end, and builds the rows in view. New React blocks in those rows, such as a diff, are drawn by a later commit, so the timeline counts as drawn only after `IslandHost` has committed them (`IslandHub.whenDrawn`). The press then shows it as it is, and moves it to the end only if the upkeep put it there or has not drawn it since the reader left. For a running session the press first draws the text received since (`useTranscriptTail`), and the chat keeps taking it in until its column opens. When that needs new rows, for example for a new message or tool, the timeline counts as behind. Until the first frame it is painted in, the box carries `data-unseen`: text, parts and footers that arrive then take their full height at once, and later ones glide as usual.
- The timeline is behind, for example because the upkeep has not run yet, or a reply finished after the last upkeep (`idle` in `TranscriptVersion`, which is kept only while the transcript is), which moves the place the chat opens at. The row is highlighted first. In the next task the timeline becomes active outside its column (`ShownEarlyContext`), takes the missing rows and its place, and only then the column opens. Its list connects only after its scroller mounts, so `useEarlyPlacement` places it when the list registers. Until the column opens, a composer that changes height moves the timeline only if its recorded place is the end.

`SessionTranscript` reads the session itself in the last two cases and drops the column's callbacks and refs, since the column still belongs to another session. `placeOnEntry` must agree with the entry effect of `useChatTimelineScroll`; if they differ, the text jumps when the column opens. One difference is expected: a reply can end between the press and the entry, and the column would then open at its start. The place a timeline is shown at is therefore recorded (`markShownPlace`), and the entry keeps it unless the reader opened a link or a waiting page.

### Why settle geometry before reveal and not fade an unsettled timeline

Each opened session has a reveal gate held until viewport positioning completes; the timeline then stays end-pinned unless the reader releases it, while measured row heights settle. A bounded settle still reveals continuously growing content, and immediate visibility after settling avoids delaying reading with a fade; Markdown highlighting only recolors its already laid-out geometry.

### Why close the reveal gate in a microtask and not directly in the layout effect

Rows can acquire holds in layout effects during nested synchronous mounts. A microtask runs after those effects and before paint, so the gate includes every hold for the commit.

### Why wire the history loader during render and not in a passive effect

The scroll hook needs history loading while the timeline controller needs scroll commands, so a ref connects them. Entry restoration runs in a layout effect of the same commit; the current loader must already be assigned, and linked-message traversal retains browsing history so trimming cannot restart its search.

### Why jump between turns and not smooth-scroll across virtual rows

Virtualized row remounts can cancel a long smooth scroll before its target. Prompt navigation uses an immediate jump; synthetic turns select the preceding real prompt to keep the rail stable, and its mark requires 3 real prompts because shorter rails look like a stray dash. Mini chat omits the navigator panel because it is too narrow.

### Why a published lead reply opens a separate exchange

Chat reads `metadata.openchamber.leadPublished` by assistant ID on both live updates and history loads. Each explicit publication appears as a separate completed assistant message, even if the surrounding turn fails. Direct OpenCode readers such as VS Code use `metadata.openchamber.leadReplies` to show the text after its calling step. A matching message from the web stream or history replaces that projection by ID, so Chat shows each answer once. Older marks still name the original final answer. A display-only boundary keeps each answer from replacing a previous reply or sharing its copy action. Activity shows the full transcript, including the lead's private continuation.

Rendered pages and complete UI blocks are addressed to the reader even when the lead stops before publishing text. Project those parts in place under their original message and call IDs so form state survives a view switch. A later publication replaces that projection, and the live tail must never substitute unfiltered parts for it. In lead Chat a settled form stays visible even on a direct turn. A reply block's recorded answer opens a human exchange without a second prompt bubble.

Chat also shows a background secret request while it waits. For a script, keep only the card with its own call ID so the answer reaches the waiting call and the script stays in Activity. The live comparison checks both sides so the card disappears when the call settles.

### Why the live message has a slot in the lead projection

The ordered pass decides who owns the streaming message at its own position. A newer input may have changed who owns the end of the transcript. Direct text streams through the regular live tail. A page change or a possible closing fence updates the background slot without classifying the history again. Compare appends with the last **read**, not the last displayed text: several private chunks may separate two visible changes. Markdown still decides whether the candidate really draws. A replacement snapshot has no append guarantee, even with the same ID.

### Why Alt+Up and Alt+Down step between prompts

Plain arrows keep native scrolling so the reader can move a few lines within a long answer. The focused transcript handles Alt+Up and Alt+Down before the window shortcut can step files in an open diff panel.

A background report, a dispatched session's result or a workflow report opens a turn of its own, and a prompt another session sent (`metadata.openchamber.promptedBy`, `readPromptOrigin`) arrives as a `user` message, so stepping over `turnIds` stopped at deliveries the user never wrote. The keyboard step and the prompt navigator therefore read one list, `usePromptRail`'s `promptTurnIds` (built by `buildPromptPreviewsByTurnId`), while the timeline keeps grouping by every turn. A delivered prompt stays in the list when the session's prompts are its lead's (`isOperatorChildSession`) or when it is the first prompt loaded, the same rule `planExchanges` uses for the "from session" exchange break, so a session an agent started still has its opening task to jump to. The marker is the server's metadata, never the prompt's text. Reading inside a non-prompt turn counts as sitting between the prompt above and the one below: Alt+Up goes to the prompt above, Alt+Down to the next one, and Alt+Down below the last prompt does nothing instead of jumping back up.

### Why a clicked transcript marks itself instead of trusting `:focus-visible`

A click focuses the transcript so that Space, arrows and Page keys scroll it. Chromium then turns `:focus-visible` on at the next key, and again when the window regains focus, which drew an outline around the whole chat. `lib/pointerFocus.ts` marks every area around the press that carries `FOCUS_REGION`, since a click on an error's text focuses the transcript around it, and the mark goes only when Tab brings focus there. Removing the outline would hide where Tab landed. Clearing the mark on blur would bring the outline back when a dialog returns focus.

### Why preserve layout capacity and not measure the visible work-status card

The containing row supplies width independently of panel visibility, preventing visibility from changing its own fit measurement. Eligible panels stay mounted for animation, the right slot reserves the column while the context panel covers it, and an enabled panel that cannot fit remains available as an overlay.

### Why hold stopped-space loads and not wait for request timeouts

Session messages live inside the space, so stopped or unreachable spaces show their placeholder while loading is held. Space recovery and reauthentication retry held or failed loads so the error view ends with its cause.

### Why blink loading rows and not continuously pulse them

Hydration can wait minutes for OpenCode startup. Loading rows use the shared 1 s blink and stop animating behind the expanded composer.

### Why keep a minimum scroller width and not allow it to collapse to zero

The scroller keeps a 1 px minimum width because zero-width rows lose scrollable height and their saved scroll position.

### Why a read-only chat keeps a recording composer mounted and not move the recording to the app root

The recording, its keys, its failure salvage and the transcript's routing to its origin draft all live in the composer's `ComposerDictation`. Moving them to an app-root host like plain fields have would rebuild that machinery for one case. Keeping the composer mounted, hidden, only while a recording is active leaves every path the same as a switch between two editable sessions.
