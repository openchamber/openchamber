# Chat input composition

## Ownership

This directory owns the ChatInput composition, its local state, event handlers
and rendered form and dialogs. The parent composer directories own the prompt
language, editor, attachment conversion and outgoing-message builders.
`ChatInput.tsx` keeps its existing props and memoized export. It connects named
domain objects; each consumer's dependency type selects only the fields it uses.
Draft text, editor lifetime, completions, drag state, history search, mobile
panels and pending attachment work have separate owners. Runtime detection and
preferences are inputs to these owners.

## Invariants

- Hooks run unconditionally in the same composer instance. Effects retain their
  ordering, including draft restoration before pending text is consumed.
- The text store, editor view, refs and stable handlers keep the original
  composer lifetime. Moving state into a hook adds no subscription.
- Render helpers return the existing JSX without introducing component or DOM
  layers. The file picker stays mounted outside the pill/full-editor branch.
- Submission captures its target and recovery state before asynchronous work.
  Extracted action and failure handlers receive that same captured state.
- `/catch-up` chooses its instructions from the send target before a draft
  becomes a session. A draft receives only the project overview and asks
  before Done. Only an existing session receives task maintenance instructions.
- Dependency types select the fields a module consumes. Type-only imports do
  not introduce runtime dependencies between the composing hooks.
- `useComposerSending` creates and publishes both outgoing handler refs. Queue
  and submission mechanics receive those refs, and external submit requests
  follow draft restoration. Dictation handles only recorded transcripts.
- `saveAttachmentsHeldForSend` owns one abort controller per uploading draft.
  `AttachmentUploadStrip` listens only to that draft. It shows the total size
  until the transport reports bytes sent. Cancel and changing servers abort
  the write. A failed write leaves the draft intact, and a 413 points to the
  upload limits on the server and reverse proxy.
- `useComposerFileIntake` queues video choices by composer. `AttachmentDownscaleRow`
  shows one choice at a time. Send and Queue check for outstanding choices
  and conversions, including when they resume after a file read or upload, and
  the button that sends or queues stays disabled until the last one settles.
  Canceling an earlier upload leaves the video choice in place. Only Compress
  starts the worker. The usual intake path attaches the result or the original
  the user chose. On the local desktop a file with a native path skips the
  choice above the upload limit and attaches as a path. Video citations append at the end to preserve text selected
  during compression. Changing drafts or servers and unmounting the composer
  cancel the queue. Moving one draft to another folder keeps it, by the same
  rule `useComposerDraft` uses to move attachments. See `lib/video/DOCUMENTATION.md` for the limits.
- A send or queue that resumes through a handler ref after a wait (files still
  being read, held files being saved, a space starting, open permissions or
  forms being dismissed before a send turns into a queue) passes the draft key
  it started in (`startedInDraft`). The ref then holds the handler of the draft
  on screen, and a handler for another draft drops the call, so opening another
  session during the wait never sends that session's unfinished draft. The
  first draft keeps its text; nothing is sent until the user presses Enter
  again (#8013).
- Send and Queue capture the current mode before waiting. Switching modes
  cancels preparation even when the user switches back. It prevents the next upload. An upload
  already in flight can finish so a deliberate retry reuses the saved file.
  Start and Send also checks the space, draft, model and unchanged input.
- A queued row's Send always delivers its captured prompt, files and context.
  A shell command uses only the live command text. If Send, a magic prompt
  or Queue fails while its draft is in shell mode, restore the prompt and
  files once when the shell closes or the user leaves that draft. The queue
  owns recovery of a queued row's files.
- A draft has one send or queue write in preparation at a time. A second Enter
  or Send in it is ignored from before the pending-input, attachment and
  held-file waits until the draft is taken (#8939). Waits resume through
  `submitComposerRef` or `queueComposerRef` inside the same preparation. A send
  that becomes a queue write, or a queued command that becomes a send, ends its
  preparation right before the handoff, or the other side would ignore it. Another draft prepares and sends on its own, and so
  does each queued row's Send. Command work that runs after the draft was
  taken holds nothing.
- A preset that arrives while its draft is being prepared, from a starter or a
  ready Start and Send, goes into the composer text. The waiting send takes it
  along if it has not read the draft yet; otherwise it stays for the user.
  Repeating the preset already in preparation does nothing. A preset blocked by
  an open choice, such as a large video, goes into the composer text the same way.
  A dictated message is already there when its send starts, so it is never added
  again, even if a citation landed in it during the wait.
- Abort prompt ownership follows the session being left. Abort acknowledgement
  and shortcut reach belong to controls; file-drop eligibility belongs to drop.

- New Chat text keys on its Chats bucket while its prepared directory changes,
  so the first keystroke's directory preparation cannot clear or strand text.
  Inline comments use the managed Chats root through preparation, consumption
  and retry. A separate work slot keeps its own comment key. Ordinary No
  project drafts share the existing unsent composer on the same runtime.
  Returning to that composer shows its current contents. Each new visit
  needs a fresh Send and validates its own destination and upload.
  VS Code's sidebar chat keeps per-folder drafts. Native editor drafts use the
  tab's own id for text and comments, so two draft tabs in one folder stay
  independent when VS Code restores them.
- Draft restoration precedes pending-input consumption. Deferred focus is
  replaceable and cancelled when history search opens, so an old frame cannot
  steal search focus; pinned chats focus only when already being worked in.
- Input handlers read the live document even before React renders the previous
  key. IME composition bypasses autocomplete interception, including WebKit's
  keyCode 229 fallback.
- A picked command goes into the editor directly. Command rows select on the
  touch `pointerup` and keep editor focus, so a keyboard that composes the typed
  word is still composing then, and the controlled writeback holds every write
  until the composition ends.
- Shell-mode entry consumes its trigger in the same transaction, including
  mobile keyboard and paste paths, so a later caret write cannot use stale text.
- Plain Up starts prompt recall only in an empty composer with no files or
  pending comments. Up and Down step at either end of an unchanged recall.
  Editing the text or attachments ends browsing so the arrows move the caret.
  Clearing the draft starts the next recall at the newest prompt. History
  skips entries without text or restorable files, including old comment-only
  sends. Only the draft endpoint can restore a blank field.
- History normalizes shared-page markers to local reference links and keeps only
  the page id, title and host alongside them. Recall rebuilds the chip for the
  target draft and reads the page again, so a saved prompt cannot replay stale
  answers or bypass the current sharing policy.
- In normal mode, empty-composer history recall edits the newest editable queued message
  when present; recalling a copy would queue it twice. Shell mode leaves the
  queue alone and recalls the session's shell commands, and a shell submission
  sends only the typed command without taking queued prompts, so Enter never
  runs a queued prompt as a command. Shell mode treats file mentions as
  literal text. Direct Send, automatic review and permission fallbacks to
  Queue, and parallel launches in shell mode skip file reads, conversion
  and uploads.
  Local and extension action commands
  execute before attached context or queue items are consumed. `/compact` is
  the one queued action: Queue follow-up captures it without consuming attached
  context, while Steer and idle submission keep the direct action path. Typed
  actions stay outside bulk/manual Send and input history.
- A new worktree stays pinned while its list refreshes so target validation
  cannot reset the draft to the project root. Target dialogs retain the project
  they opened for even if the draft changes.
- Attachment and reference callbacks retain the draft they started with.
  Completion after a switch updates that draft's saved state, never whichever
  composer now owns focus. References that fail to load leave no empty chip.
- File intake reserves a citation before inserting its text, follows converted
  filenames, and cites rejected files only after successful attachment. Sends
  and queue writes wait for current intake to settle.
- Attaching inserts after a selection and never replaces it: attached, dropped
  and pasted files, mentions dropped from Files, and linked references. Opening
  a saved draft selects all of its text, so replacing the selection wiped the
  draft and left its files attached but uncited. Typing and text pastes still
  replace a selection, including a large paste kept as a file.
- A folder dropped from the system file manager becomes a path mention, like a
  folder dragged from Files. Its `File` has no readable bytes, so nothing is
  uploaded. Without a native path (web, a remote host) the drop shows the
  attach error.
- The video warning uses the same model package, input list and 20 MiB
  limit as Send. A change of model, capabilities or clip size rechecks the
  attachment. Send and Queue filter the selected model's inputs before a
  held video can be encoded. A side question uses its own model for both
  the warning and the send.
- Text and attached comments determine which files leave with a send, with
  annotation screenshots included. Deleting a citation omits its file while
  undo can bring it back; names survive reload as unavailable chips.
- Compatibility warnings follow the files Send would include after draft
  restoration. Deleting the last citation lets Undo warn once again. Returning
  to an unchanged draft on the same model stays quiet. The main composer waits
  for the shown session to match the live selection because the model can
  switch before the draft. Pinned chats and BTW have their own selections.
  A video over the direct limit on a model that takes video names the size as
  the reason, never the model.
- A click on a video chip plays the held `File`, which works before the upload
  has a data URL. The preview drops that file once its close finishes.
- An existing worktree draft keeps its attachment slot at the checkout root.
  Its start folder stays on the draft after resolution. A null folder means
  resolution is pending. Ordinary Send uploads to the resolved root or project
  subfolder. Parallel runs share the active project's upload location. Check
  the original draft, checkout and resolved folder throughout preparation,
  and the actual project destination for a parallel launch.
- Mentioned documents and images convert at send or queue time because later
  queue delivery cannot read those sources. Queue capture resolves confirmed
  mentions, snippets and context against what the user saw when typing.
- Session-link and reference resolution publishes results synchronously to refs
  so an immediate send sees them. A second send cannot overtake an outstanding
  resolution, and an unreadable link remains literal text. Pasted reference
  links reset on runtime switch, drop a tracker entry when its re-paste fails or
  when `useTrackerAuthStore` disconnects their tracker provider or site, and
  outgoing send and queue assembly filter out disconnected tracker references.
- A paste gives the shared-page key and a labelled PIN to page intake before
  CodeMirror sees the text. Undo, the draft and pasted files only see the
  cleaned text. A pasted page replaces a selection directly. The PIN popover
  anchors to the inline chip in this composer's form and keeps its mobile
  editor mounted while the PIN field has focus.
- Send and Queue reveal the first attached page without a prepared copy and
  leave the draft intact. A page that was opened elsewhere can still be
  waiting for its document. Once ready, each page gets one marker shared by
  its position in the message and its context. Queue editing and recovery
  restore the inline chip before the next send makes a fresh marker.
- The outgoing send captures identity, selections, effort revision and recovery
  context before any asynchronous preparation. A later session switch cannot
  redirect either the send or its bookkeeping.
- A first Send from No project keeps the original text, files, comments
  and hidden parts in the draft until the store selects its pending session.
  The send prepares path notes privately. It gives hidden
  parts their IDs early so they stay with the original composer on a switch.
  A changed visit or changed input stops preparation. A late response must
  leave the live draft alone, including anything the user removed. A failed
  send after selection restores the originals under the reopened draft or
  the confirmed session. A retry keeps the hidden part IDs and their order.
- A guest command that fails or returns no item restores its input under the
  original draft identity, even after a visit change. Preserve newer text and
  never repeat the command. A successful stale result cannot add a reference.
- After session creation, a failed first prompt restores its inline comments
  with the text and files in the confirmed session and directory. Failure
  before creation keeps them under the original draft.
- Every failed send restores consumed text and context under its captured owner
  while preserving newly typed content and new attachments. That includes the
  queued messages the send took, with their files and context, the inline
  comments the send consumed, and the hidden context waiting in the composer
  (such as a merge conflict's details). Comments go back under the runtime they were
  taken from, so a rejection that lands after a server switch never fills the
  same directory and session on the new server. The taken messages' goal arm
  and the pending synthetic parts, the composer's own and the taken messages',
  live outside the draft: while the composer still shows the draft that gets
  the text back they return at once; otherwise they wait for that draft
  (runtime, directory and session) and return when a composer shows it again,
  never arming a goal or adding notes in the composer shown meanwhile.
  They wait in memory, so a reload drops them. A failed queue write restores
  its captured items by the same rule.
- A hidden context part gets a message id the first time a send takes it,
  also from a queued message, or when a failed queue write gives it back, and
  keeps it. A retry sends it under
  that id, and OpenCode answers a known id with the record it already has, so a
  part admitted before the send failed is not stored twice. A queued message
  keeps the id with the part and the server delivers the part under it; a part
  without one gets its id from the server at delivery, so it sorts just ahead
  of the message. A part with an id belongs to the draft that took it: when the
  composer leaves that draft, the part waits for it, so another session's send
  never takes it. Parts nothing has taken yet stay with the composer. A send or
  a queue write takes only the hidden context that was pending when it
  started, so one that waited on a file read leaves the context of the
  session opened meanwhile, and still takes its own parts that went to wait
  for its draft when the composer left it. A queued row's Send takes none, since the
  composer's text stays behind; when it fails, the row's parts come back with
  their ids. The text such a send or queue write took is cleared from its own
  draft, and a failed queue write gives it back there (`clearDraft`,
  `restoreDraft`), so the composer of the session opened meanwhile keeps its
  text, mentions and saved draft. The draft is cleared only while it still
  holds the text the send took, on screen or not, so text typed into it
  during the wait stays. A failed send or queue write always gives its text
  back after the draft, so when the draft still holds that text it shows
  twice, as `restoreDraft` does on `main`; losing the failed prompt would be
  worse. A preset's send took the composer text it started from, kept across
  the waits it restarts after.
- Editing a queued message removes it from the queue and restores its complete
  content from the owner, including attachments and armed goal. Text already in
  the composer stays, with the queued text after it following a blank line. Hidden
  context keeps its ids. When the composer shows another draft by the time the
  message arrives, the whole message goes back to the draft it was queued from,
  the way a failed queued send does. Scheduled or
  already-delivering items stay outside manual delivery to prevent duplicates.
- Send and Edit waiting for a queued row's server ID belong to the composer that started them. Leaving that session or runtime cancels the wait quietly. The phone's collapsed and expanded composer share the same scope. Send captures the pending receipt and model at the click, because the optimistic row may be replaced while Send prepares.
- A queued goal travels with its captured message. A queued-only send leaves
  the normal composer's armed goal and remembered effort unchanged. When it
  fails, the restored message arms its own goal, as Edit does.
- Steering a draft leaves queued messages and their attachments for later.
  Send on a queued row still takes that row, and submitting an empty composer
  still sends the queue.
- A question that still holds a turn requires inbox delivery because waiting
  for idle would deadlock the queued reply. Deferral follows successful message
  admission, while shell and local action commands cannot defer that question.
- Comment mode's only submit attaches the comment. Normal sends and queue
  actions remain inert, normal draft state stays intact, and the comment's
  recording cannot deliver a transcript to the normal draft.
- Dictation belongs to its starting draft. Its composed text reaches draft state
  before submission so failure recovery retains it; an absent mobile editor
  cannot stand in for the pending draft. A draft moved
  after Insert and send was confirmed keeps the text unsent. A dictation exit
  releases only the dictation hold, even when an ordinary send is waiting for
  the editor.
- Mobile panel state publishes before blur so keyboard dismissal cannot collapse
  the editor beneath the sheet. Native picker handoffs avoid briefly restoring
  the keyboard between overlays, and iOS focus restoration stays inside the tap.
- The mobile dictation engine and model-sheet hosts stay outside pill/editor
  conditionals so a morph cannot interrupt a recording or hide an open sheet.
  Salvage text height respects editor and screen bounds before becoming a floor.
- Reference-picking and large-paste choices remain scoped to their original
  draft. Delayed paste actions read live text and attachments, and unmounting a
  focused composer disables native image commits for the next keyboard field.
- An explicit large-paste choice restores the post-insertion selection after
  focusing the editor, so the choice's focus handoff keeps subsequent typing
  beside the inserted text or file reference.
- Programmatic text restoration does not open typed-token pickers. Completion
  marks its occurrence before the synchronous edit callback resolves another
  trigger, and caret edits place text and selection in one transaction.
- A picked skill, snippet, emoji or session replaces its typed token, places
  the caret and resolves the next trigger in that one editor change. Nothing
  about a pick is left for a later frame, so text typed right after it keeps
  its place and its own picker. These picks, and agent, file and extension
  picks, focus the editor before they edit: a click on a row blurs the editor,
  and a blurred editor takes an edit without moving the browser's caret.
  Command rows keep the editor focused through the click, so a command pick
  has no blur to undo.
- A native first-message request waits for the target project's defaults. Existing
  draft content receives its text without auto-send, and a request for a different
  draft is dropped so a shortcut cannot clear or send user-owned content.
- Pending form and permission display scope follows the column and descendant
  sessions; send-time dismissal excludes metadata-linked background children
  (`ownWork` and `workflow-agent`) and their descendants so a parent send keeps
  worker prompts actionable.
  BTW sends and Stop use the fork's activity while queue actions still belong
  to the parent; promoted forks explicitly retire their retained boundary text.
- A stopped isolated space is rejected before catalog checks because its catalog
  cannot load. Folder probing skips container paths because host stat cannot
  establish their existence.
- Bookkeeping references are attach-time snapshots whose failures cannot turn an
  accepted send into an error. New-session bookkeeping reads the minted ID only
  when the captured send had no session, preventing a switch from redirecting it.
- Extension chips reopen the declared panel or dialog with their item; opening an
  already open panel cannot toggle it closed. Removed or unsupported extensions
  report unavailability rather than opening an empty host.
- Model metadata, visible-agent arrays, language registries and controlled
  selections retain identity when their content is unchanged so typing cannot
  repeatedly scan catalogs, retokenize the editor or rerender controls.
- The goal counter passes changing text length only while armed so ordinary
  typing cannot rerender the footer. Acknowledging an abort clears the previous
  run's hold so working feedback can resume for the next run.

## Decisions

### Why the composer owns video choices across editor swaps

On phones, the pill and the editor can replace each other during compression.
The queue follows the stable composer ref and `videoDraftKey` so the worker
survives that swap and cannot attach its result to a different draft.
Only the row subscribes to progress.

### Why the file picker keeps one node and not one per composer variant

The input stays outside pill and full-editor branches so variant changes cannot
detach an open native picker or clear its shared ref. Its memoized wrapper also
avoids React reapplying unchanged name and type attributes during streamed updates.

### Why optional dialogs mount on first open and not merely render closed

Attachment previews bring the diff and Shiki stacks, and guest dialogs bring the
extension bridge. A closed lazy component still loads its chunk, so these bodies
mount only after their first open and remain available for closing animation.

### Why mobile composer state outlives the editor node

The collapsed pill has no editor node, so preset and dictation submissions carry
explicit text and read pending draft state. The kept CodeMirror view avoids
rebuilding an editor inside the expansion tap before the browser can paint.

### Why queueing a message leaves the viewport alone and does not jump to the end

Queueing adds a row to `QueuedMessagesStrip` inside the floating composer slot,
already visible at any scroll position, and inserts no transcript row. Direct
sends keep `scrollToBottom` (`scrollToBottomOnSend`) to bring the sent prompt
into view, while queueing and later queue delivery both preserve a scrolled-away
or follow-stopped reader's position. Jumping to the live edge on queue was an
artifact of the replaced user-row-anchor scroll design and pulled readers away
from earlier turns or the start of a long streaming reply (#8469).

### Why a pick edits the editor and not the draft text with a caret fix a frame later

Skill, snippet, emoji and session picks used to write the whole draft through
`setMessage` and, on the next animation frame, set the caret and resolve the
trigger again from the text as it was at the pick. Text that arrived before
that frame was already in the editor: the frame moved the caret back in front
of it and closed the picker that text had opened, so `@name` typed right after
a Tab on a skill showed no suggestions. The verify stand hit this in 5 of 30
plays of `chat.prompt-parts.send-and-preview`. `replaceTypedToken` makes the
same edit as one `replaceRange`, as agent, file and command picks already did,
and the editor's change callback resolves the trigger from the live text.

The old frame also hid a second fault that agent, file and extension picks
had in the open: they edited first and focused after. A clicked row had blurred the
editor, the browser put its caret at the start of the prompt on focus, and
text typed before the editor's next update landed there
(`composer.autocomplete.click-then-type`). Focus now comes before the edit in
every pick whose row takes the click.

### Why a failed send puts taken queued messages in the composer and not back in the queue

The take removes each message from its queue before the prompt goes out. When the response is lost, OpenCode may hold the prompt anyway: a steer waits in its inbox, and the send's confirmation reads only history. Queued again, the message would then reach the agent a second time with nobody asking. In the composer it waits for the user, the same as typed text.

### Why recovered hidden context keeps its id and not a record of what was admitted

A send admits each hidden part with its own request before the prompt, so a failure can land after some parts are stored, and a lost response leaves even that unknown. OpenCode answers a synthetic id it already holds in the session with that record, so sending the part again under the same id is right whatever happened, while a record of admitted parts would be wrong exactly when a response was lost.

### Why stable callbacks are event-only and not render helpers

Their identity lasts for the composer lifetime while the closure updates with
the latest render. Calling one during render can observe the previous closure;
event-time draft reads use the live text store or editor.

### Why the submit guard is per draft and not per composer

The composer stays mounted when the user opens another session, so one lock for
the whole composer swallowed an explicit Send in B while A waited for a file.
The guard is a ref because a second Enter can arrive before a render, and
`pendingFirstSend` covers only a new session's first message. A preset does not
wait for its turn: it already carries the draft's text, so sending it after the
first send would deliver that text twice.

### Why hooks and render helpers share the composer instance

Keeping the existing state and effect lifetime preserves editor focus, pending
work and memoized child props. Separate stateful component trees or a new shared
context would change those lifetimes or their update boundaries.

### Why dependencies travel as domain objects

The composition connects owners without destructuring and reassembling their
implementation fields. Render helpers consume the same typed slices, keeping
form and dialog wiring independent of a state's internal declaration order.
