# UI hooks

## Ownership

`packages/ui/src/hooks` holds React hooks that connect shared surfaces to app state: session activity and status, the chat timeline's scroll ownership, TTS and dictation playback, URL routing, keyboard shortcuts, directory and project resolution, worktree resolution, background synchronization, and the desktop tray bridge.

A hook here owns the lifetime of what it subscribes to. Mechanics that another module already documents stay there: chat scroll detail in `components/chat/lib/scroll/DOCUMENTATION.md`, read-aloud playback in `lib/voice/DOCUMENTATION.md`, URL semantics in `lib/router/DOCUMENTATION.md`, worktree reads in `lib/worktrees/DOCUMENTATION.md`, and provider registries in `lib/source-control/DOCUMENTATION.md`.

## Invariants

### Video previews

- `useVideoPoster` decodes only visible attachments and cancels sampling when
  they leave the viewport. `useVideoPreview` owns the desktop close target
  and discards pending downloads and prepared shares when the viewer closes.

### Session activity and queued sends

- A pending permission or a form that still holds the turn makes a session idle, so the send button stays a send and the user can supersede the prompt. A form whose tool call has ended holds nothing, and the turn keeps Stop and Queue.
- In `useAssistantStatus`, an active (`running` or `pending`) tool call takes precedence over an unclosed trailing text or reasoning part, matching `readSubagentActivity` and keeping `hasActiveTools` aligned with `hasBackgroundableWork` (which scans all parts for running backgroundable tools). OpenCode's wire format omits `time` on assistant text items, so projecting an open assistant message after a reload leaves a trailing text part without `time.end`; preferring active tools keeps the status row and scroll-to-bottom pill reporting the running tool while it runs.
- The trailing assistant message is a transient fallback only until the directory's status snapshot arrives. OpenCode lists only running sessions, so once the snapshot has landed an omitted status means idle. A turn OpenCode was stopped under keeps its assistant message incomplete forever, and must not read as busy.
- A running background subagent does not hold the prompt queue: the parent session is idle and accepts a prompt, as the server queue does.
- The queue re-reads its state at dispatch time instead of trusting the render-time snapshot, and keys in-flight sends by session rather than directory, so a session that moves mid-send cannot start a second send from its new directory.
- A queued message is delivered as captured: mentions resolved, attachments kept, and the send configuration recorded at queue time. Legacy items without captured configuration retry until configuration hydration finishes instead of being stranded.
- `useQueueActionScope` cancels Send and Edit still waiting for a queue receipt when its key changes or the composer unmounts.
- `useHeldQueuedSendRestore` gives a failed send's held goal arm and hidden notes to the composer that shows their draft again, once, and holds the hidden notes a send or a queued message already took for their draft when the composer leaves it; the rule itself is in `components/chat/composer/input/DOCUMENTATION.md`.
- OpenCode v2 writes the provider and model on the assistant message, and a send switches the session record before the prompt goes out. The session record therefore names the next turn's model before any answer exists, and the composer's model only counts before the first answer.
- A running compaction names no model until it ends, and its compactor (`agents.compaction.model`, or the session model) can differ from the thread's. While the newest compaction runs, the status row names no model rather than the thread's; an older record still marked running does not count once a newer compaction exists.
- A provider's rate-limit reset comes from the 429 body, top level or under `error`, as an ISO date or epoch seconds or milliseconds. OpenCode caps a retry at 15 minutes, so a limit that lifts later otherwise shows a retry bound to fail again. Reset headers stay inside OpenCode and never reach the client.
- The tray merges status by session: a missing or idle entry from one store never overwrites a busy or retry entry from another. A session counts as active when either the synced child stores or the cross-project status map says so.

### Agent memory

- The client memory store feeds the Project notes panel, the Work status memory count and OpenChamber tools settings. What a session is told about memory is decided server-side by `packages/web/server/lib/session-knowledge`, so this store is not the session index.
- The session directory is resolved to its project before the store is keyed. A session in a worktree carries the worktree's path, and keying by it files memories under a project nothing reads.
- The directory is a parameter, not a read of `useEffectiveDirectory`: the hook runs above `SyncProvider`, and that hook throws outside the sync context, which blanked the whole app.
- The store reloads on `agent-memory-changed`, because the agent writes mid-turn through its own tool.

### Terminal keepalive

- Terminals are touched once per directory. A terminal inside an isolated space is touched in that space, so its own runtime sees the activity and does not idle-reap a session whose tab is still open.

### Project actions on another server

- `useOwnServerActionDiscovery` lists each directory in an isolated space or on another machine that still has a running project action, on that directory's own server, for the sidebar. This computer's listing never includes such a run, so the sidebar learns that it ended only from that server. It lists only while such an action runs, and stops once the listing marks it exited. It reads the directories from the terminal `sessions` map only when that map changes: terminal output leaves the map as it is, so a burst of output walks no directories and keeps the observers it has.

### Catalog reads

- A failed catalog or model-list request keeps the previous answer. An empty successful answer and a failed request are different states and never look the same.
- Model lists are re-read when the provider catalog changes, on a provider login and on a runtime switch. A panel restored at launch otherwise keeps the empty answer OpenCode gave while it was still starting.
- Directory-scoped lists name the current directory. Without one, the answer describes OpenCode's own working location, which need not hold the project's models.
- `useDirectoryDefaultSelection` hands over the defaults of the directory it was given last. An answer that arrives after the caller moved to another directory, or to none, is dropped, so a form whose project changed while defaults resolved never starts on the old project's agent or model. It returns `true` while the answer for the current directory is outstanding, so the form can hold Save; a failed or empty answer ends the wait too, and is handed over as `null` so the form can drop what the previous directory's defaults filled in.
- `useCatalogLoadFailure` loads a directory's models and agents and reports each list that failed for good: not loaded, no load running, no automatic retry due. Only the active project is retried by the app, after 3 s in `loadProviders` and every 2 s by the startup recovery in `App.tsx`, so there it waits 3.5 s of quiet, and a running load of either list counts for both because the recovery asks for them in turn. A finished load replaces the directory's snapshot, which starts that wait over. A longer automatic pause added elsewhere has to raise the 3.5 s.
- `useChatsRootLookup` asks the server for the Chats root while enabled and the root is not confirmed, instead of waiting for another reader to, and reports a failed lookup until `retry`. It returns no root until the server confirms one: a root stored by an earlier launch can name a folder the server has moved away from, and a form that read its lists or defaults could save them. `useChatsRoot` only subscribes, so a form that needs the root and finds no cached one would otherwise wait for good.

### Live readouts

- One clock drives counters and blinks every second and spinners every 250 ms. It runs at the fastest subscribed rate and stops with the last subscriber. Native transcript rows join with `subscribeDurationTicker` every second. The progress glyph and shimmer need no subscription.

### Chat timeline scroll

- `useChatTimelineScroll` decides which of two modes is active, `following-end` or `free-scrolling`, and issues one deterministic scroll command for the list. The list's own `maintainScrollAtEnd` stays off so only one writer moves the viewport.
- Opting out of automatic movement follows real gestures (wheel, touchmove, pointerdown, key, frame scroll, row expand), not inferred intent from scroll positions. Each gesture bumps a generation counter; in-flight automatic movement compares its captured generation and aborts when they differ. There are no guard, settle or entry-stick timers.
- A remembered reading position is captured before the list is hidden, because ref cleanup can run after the hide when nothing measurable is left. A hidden container never overwrites it.
- A message link is an explicit request: it loads history until the message is found or the history ends. A remembered position is a convenience and gives up after a few batches.

### Pinned knowledge and the phone's pinned row

`useSessionKnowledge` is the one reader of `useSessionKnowledgeStore`
(`stores/DOCUMENTATION.md`). It reads when the store holds nothing for the
session, when the pins on the session's record differ from the ones the held
answer was read for, and when the last read failed. A new subscriber to the
event stream is told at once that the stream is ready; the hook skips that
replay, so only a later connection earns a read.

`usePinnedMessageLabels` gives one label per pinned message. A message in the
loaded transcript is read from there; any other is read from the server once,
and the reads are shared by host, session and message, so Work status and the
pinned row never read the same message twice. `last` reads only the last
message the server still has, which is what the closed row shows. A new `retry`
value reads failed labels once more: Work status passes one per mount, the row
one per sheet opening. A failed read is never retried on its own, so a server
that keeps failing gets one request per label.

`usePinnedRowItems` builds what the row shows (`components/chat/column`). The
pinned message ids are worked out once per metadata object, because a session
record is replaced on every streamed step while its metadata object stays.
The project its notes and plans open in comes from the directory of the chat it
shows: during a switch the previous chat stays on screen while the app's
selection already names the next one.
While its instance was a draft it remembers what it showed, and shows that
again for the session the draft became until that session's pins are known.

`useKnowledgeNoteRequest` completes a note request in the Project knowledge
panel (`components/session/project-context/DOCUMENTATION.md`). A request that
arrives while the panel is hidden waits, because the drawer is about to show
it; a panel that was visible and is hidden drops the request.

`useTranscriptTopEdgeHold` keeps the reader's place when a strip above the
transcript appears or leaves (`components/chat/lib/scroll/DOCUMENTATION.md`).

### Scroll hover pause

- `useScrollHoverPause` marks the transcript scroller `data-scroll-paused` when the transcript itself scrolls within 100 ms of a `wheel` event (a mouse wheel or trackpad, momentum included; a wheel that starts inside a nested scroller such as a reasoning trace, a code block or a long sticky prompt, or a mostly sideways one, never counts, even when it chains on to the transcript) and clears it 150 ms after the last such scroll; `index.css` then lets a clear layer over the content (`.oc-transcript-content::after`) take the pointer. The content itself never gets `pointer-events: none`: that property is inherited, so each switch restyled every element of every built row, 470 ms for a reply of 20,000 code tokens and more for formulas. The layer forwards no clicks. Only `wheel` arms it, and never with a button held: a scroll the app makes itself (following a stream), a scrollbar drag, keys, touch and a drag selection past the edge never pause. Any pointer movement or press ends a pause at once. A press with the pointer perfectly still within that window still lands on the scroller rather than the content.
- The reason is Tailwind's `group-hover`, which compiles to `.x:is(:where(.group):hover *)`. The trailing `*` gives Chromium an invalidation set that marks every descendant of an element whose `:hover` changed, so as rows moved under a still pointer each entered or left row (a whole message) was restyled: frames of 30 to 60 ms in the M5 scroll traces. The set is built from every `group-hover` class in the app, so the pause, not a change of those classes, is what stops it.

### List scroll memory

- `useListScrollMemory` covers a list that leaves the screen together with its scroller: a file preview, a diff tab. It records the offset per key from the scroller's own scroll events and restores it in a layout effect, so a short replacement cannot clamp the browser's restore to its own height. Lists opt in through `ScrollableOverlay`'s `memoryKey` and `memoryReady` props or `ChangesPanel`'s for its own scroller; only a raw scroller outside those primitives (`ReceivedPagesTab`) binds the hook itself.
- Content that is not the key's own (a list still loading, a loading placeholder, a failed read or search, rows a previous query left on screen) neither restores nor records (`ready`), or an offset the browser clamped to the placeholder would be saved as the list's. A binding restores once: a later `ready` flip must not move a list already on screen, which would yank it under the user. A null key is a view without a list and starts at its top; an undefined key keeps no memory and attaches no scroll listener. Each folder, search, mode and repository is its own key. A key carries what makes a list its own (runtime, directory, session, query, filter) and nothing it shares with another list; a list that refreshes keeps its rows on screen rather than a placeholder.
- A list that aligns a row of its own, the directory picker's highlighted row, does that only when the selection moves. Alignment on every content change lands after the restore and takes the position back.
- The offset map is module-level, so an offset outlives the panel that held the list. `memory` exists for a caller that needs its own map, such as a test, and must be stable: a map created per render rebinds the scroller's listener on every render.
- A virtualizer computes its first offset while rendering, before the scroller mounts, and writes it on attach; it takes the saved offset as `initialOffset` (`savedListScrollOffset`).
- The other shape, one scroller that stays mounted while a preview swaps its content, is `usePreviewReturnScroll` in `components/references`; it restores on the same node only.

### Read-aloud, TTS and dictation

- Mobile Safari only unlocks audio inside a user gesture. Playback uses one shared `AudioContext`, resumes it when suspended, and plays a silent buffer to unlock; preparation must happen before the first asynchronous step.
- Local TTS synthesizes sentence chunks in a pipeline: the first chunk plays while the next synthesizes. Only the first chunk gets a clause split; splitting every sentence would chop prosody once playback hides synthesis time.
- Dictation streams microphone chunks while recording and keeps the server's partial transcript plus the audio segments so a failed dictation can be salvaged or retried instead of recording again.
- Confirmation notifies its caller after locking the action and before waiting for audio to stop. A rejected confirmation leaves the transcript's destination and the composer's hold unchanged.
- Cancelling dictation dismisses the overlay immediately. Tearing down the audio graph can take about a second on mobile WebViews and must not delay the visible response.
- In a phone's browser, dictation holds a screen wake lock while it records, whatever Keep screen awake says. A hidden or locked tab loses the microphone, and the screen timeout would cut a long dictation. The lock starts with the tap that starts recording, because iOS grants the first one only inside a tap. The native apps record under lock and the desktop layout stays as it was, so neither holds it. Without the API, dictation runs as before.
- `useCustomServerVoices` keeps each answer with the server URL and runtime it was read for, and shows it only while both still match, so editing the address hides the old server's voices at once. It reads only a committed address (the one saved on open, on leaving the URL field, on Enter or on clearing it; the Dictation address also when the settings sync changes it, as `useCustomServerAddress` follows the address of a field it is given while that field is not focused), never a keystroke in between, only while the field still shows that address, and only after the voice keys have loaded, so a key an earlier build kept in the browser has moved to the server first. A later read for the same URL (a saved key, Retry) drops an earlier one still in flight, and a key save keeps the shown list until the new answer arrives. A failed read is never reported as a server without a list; only a 404 or 405 from an OpenChamber server too old to have the route is. Retry keeps the shown line until the new answer arrives.
- `useKeyProviders` reads the OpenCode providers that have a key, with what each means for the committed address. It reports `failed` when the read fails, so Settings shows an error and Retry, not an empty list. It keeps an answer with the address it was read for and shows only the provider list from an older address, with `matches` and `approved` cleared, so a half-typed address never selects a provider. The Key choice in Settings → Voice preselects the provider the server's `matches` names when the user has not chosen; a preselected provider is still asked about like any other, and its key goes only after the user taps Send key for that provider and server (`approved`). The browser sends only the user's choice (`keyProvider`: an id, `''` for none, absent while unchosen) and the server applies the same rule when it sends the key. The hook reads the list again on Retry of a failed voice-list read and after any Send key (`markKeyProvidersStale`, which every Key choice listens to), so a key that changed while Settings stayed open shows Send key again and a grant given in Dictation clears the same prompt in read-aloud, and vice versa. The voice list reads again only for a grant on its own server (`markKeyProvidersStale` carries the origin of an `added` or `kept` approval, and of Retry); a refused or failed approval, or a grant for another server, leaves a working list alone. A refusal is shown only for the provider, server and runtime it was sent for. An approval that fails (the request cannot be made, or the answer is not JSON or is a 5xx) shows its own line, "The approval could not be saved. Try again.", under the same rule, and Send key stays for another tap; when the provider list then cannot be read either, the field shows that error and Retry instead.
- The OpenChamber server alone decides whether a voice-list read carries the stored speech key (`packages/web/server/lib/tts/DOCUMENTATION.md`); the client holds no approvals, and the read names only the address. Opening the page, leaving the URL field and switching runtimes send only that read. Saving a key names the committed address, and only while the field shows it. The action beside a failed read and Preview send a separate approval first, with the id of the key the server last named on this runtime (`lib/voice/speechServerKey.ts`); without an id there is no known key to approve. A failed or refused approval still lets Retry read again, without the key. These two approve only the typed key: approving an OpenCode provider's key is the job of the Key choice's own action, which names the provider and the server, so a Retry never records one.
- Settings reads available OpenCode providers even before any approval exists. Only the committed address's HTTP(S) origin is sent in the lookup query. If the address has no valid origin, the query parameter is omitted. Voice requests skip that lookup when a typed key takes priority, the choice is None, or no provider approval applies to the requested origin. The built-in OpenCode `public` placeholder does not appear in Settings.
- `useGrowingList` mounts a long picker list in steps as its end comes into view, so pickers need no pages.

### Polling and control-stream synchronization

- The live event stream is authoritative for the session list. The timed snapshot only finds deletions the stream could not report, and runs while the app is visible.
- On desktop a hidden window still reports the document as visible because background throttling is off, so the poll follows the shell's own visibility events. A queried starting state can leave a window that starts hidden stopped for good.
- After a stream gap the head of the list is read, because sessions created during the gap arrive in no event. Deletions wait for the next full sweep.
- Hooks that mirror server-owned catalogs (guests, marks, source control, trackers, quota providers) re-read after a control-stream reconnect. A change made during the gap was announced to nobody.
- The server owns the browser provider choice. When the chosen extension is paused, removed or loses approval, the server writes `builtin` back and announces a reset; the hook mirrors that into the store and tells the user.
- Notifications read the app's control stream; a separate `EventSource` would consume another HTTP/1.1 connection slot in every browser tab.
- A hook that only reads a store leaves catalog loading and runtime switching to the surface that owns it.
- A search drops an answer to anything but the current request. `useConversationSearch` never shows content from an earlier key, while `useMessageSearch` keeps the previous hits visible while the next query loads so the list does not flash empty.
- `useUpdatePolling` announces a recorded desktop install failure with the running version when the store holds its id and the window is in view, which means the page is visible and has focus; a window that is not in view waits for `visibilitychange` or `focus`, and re-checks on its own from one second up to ten seconds apart, because a minimized window on Linux still reports the page as visible and a window that comes back with the focus inside an embedded frame raises no event on the page. The window in view asks the main process to hand it the failure and announces it only when that hand-over succeeds, so the notice comes once per failure: not on a reload, not in another window of the same app, and not on a later launch, while the update dialog keeps showing the reason for as long as the same release is offered. A hand-over that cannot be answered, as on a page without the desktop bridge, still announces the failure once in the window.

### Read-aloud automation

- Every finished answer present when a session opens belongs to the baseline. Opening a conversation never starts playback, and trimming back to an older answer does not read it for the first time.
- A reply claimed in one window is not read by another.

### Routing

- A route write is suppressed while a route is being applied, and only the latest applied request may normalize the current history entry.
- The session named in the URL is retained until directory and message bootstrap catch up. A route that startup would drop is not acknowledged.
- An empty route supersedes pending startup and closes Settings.

### Settings answers

- `useAnswerOrder(section)` decides which of a Settings section's answers the section shows (General and a project's Environment). No request waits for another: reads, saves and command runs go out when they are made, and the server may handle overlapping ones in either order. An answer shows only when, since its request went out, the section showed no other answer and no save or run of it was answered. A successful save or run whose answer cannot show sends one read at once, whatever else is still out, so a request that never answers keeps no later change off the screen; when it does answer, the section reads again. What the section shows therefore always includes every save it got an answer for, and it never goes back to an older state. A save or run that fails sends that read only when another answer came in between or the connection changed.
- An answer over an earlier connection, as `captureSecretRoute` in `environmentApi.ts` tells it, never shows. A write answered over one reads again on the current connection, since the server may have handled it after that connection's first read. `fail` runs only for a read whose answer could have shown, and learns whether the list on screen came over the current connection: the section then keeps that list and what is typed into it and reports the failure, and shows its load error only when it has no list from this connection. `refresh` reads again and drops the answers still on their way.
- `save` also reports the Settings save status: saving when it starts, error when it fails, and saved only once no save of that section on that connection is in flight. A module-level count of pending saves per section and connection makes a section opened while an earlier instance's saves on the current connection are pending read again as each of them settles; its first read still shows at once. A save left pending on an earlier connection holds up neither. Once the section unmounts, `isOpen` is false and the section starts no read and no command run; a save or run the user started still runs and reports how it ended.

### Secret card connection

- `useSecretConnection(enabled)` reads, while a secret card waits, whether the window's connection may carry a typed value (`readSecretConnection` in `@/lib/secretRequestAnswer`). It reads again on `subscribeRuntimeEndpointChanged`, clearing the old answer first so the card takes no value on the new route until it is judged, every 2 seconds while the read fails, and on `refreshConnection` after a failed send. A send that carried a typed value drops the answer for the route's remembered refusal, or for none, and starts a new read, since its route refused it or may have moved; any other refresh joins the read under way, so failed answers in a row cannot keep pushing its deadline out. A read gets 8 seconds, and each read that ends without an answer gives the next one twice as long, up to 64 seconds, back to 8 after an answer or a route change (`FIRST_READ_DEADLINE_MS` and `nextReadDeadline`, which the cards' fields read uses too): with a fixed deadline, a working server that always answered in 9 seconds kept the card locked for good, while the card's Decline shows whatever the read does. Only the newest read counts. The answer carries the route it was read on, so a value is never sent on a newer connection, and says whether the server judged it (`judged`) or an older server left it to the window's address. What the server said about a route lives in `@/lib/secretRequestAnswer`, keyed by the route (the URL resolver and the relay tunnel, the pair `captureSecretRoute` compares), never in the hook: its verdict on a read, and a 403 `insecure_connection` on a typed answer, which is its refusal too. Once a route has a verdict, a read without one (a 404, a page) returns that verdict instead of the window's address. The hook starts from the route's remembered refusal (`rememberedRefusal`) when it mounts, when it is enabled again, when a read fails, after a typed send fails and on a route change, so a card that leaves the waiting list and comes back, or mounts again, shows the refusal at once with its draft locked, and a 5xx after a refusal cannot unlock it; only the server's own allow on that route does. A route the window comes back to keeps what its server said; another route starts over. Kept in the hook, the refusal went with a remount or a relist, and the next 404 or page let the draft that survived go out again. An answer that allows no value also carries the relay of the window's saved connection when it has one (`relay`), looked up after the verdict and remembered with it, so a remounted card neither locks nor shows a note it is about to drop; a send over that relay leaves the verdict of the window's own route as it is. What the card does with it is in `components/chat/message/parts/DOCUMENTATION.md`.

### Model routing settings

- `useFallbackPrefill` fills an empty fallback with the default model once, from the first loaded routing config. It returns the fallback picker's handler, which saves the pick (an empty pick as no fallback). A config that loads with a fallback, or any pick through that handler, uses the prefill up, so a fallback the user unsets stays unset after the save replaces the config (#7399). The prefill is per mount: reopening Routing with a concrete default model and no stored fallback fills it again.

### Directories and projects

- Directory priority is the live session, the global session record's own `directory`, worktree attachment or metadata, draft override, chat root, the selected session directory, then the global directory. The hook and the imperative resolver share this one ordering. The record covers a session whose folder has no live store yet (#8996). Its `project.worktree` never counts, because it names the project's folder and not the session's, and a selection on another machine wins over a record that still names the old one.
- `useEffectiveDirectory` follows the chat column it renders in, so a chat pinned beside the view reads its own session's folder, except in the detached panel window, where the folder that window follows wins for every caller. `useChatColumnDirectory` is the column's own folder in any window. `useVisibleDirectory` is the live form of `resolveEffectiveDirectory`: the window's view, which a pinned column does not change. A control that opens something in the view compares these two.
- A managed chat never falls back to the active project, because that project's files, commands and skills would leak into the chat, and project actions would run inside the chat folder.
- A concrete directory that resolves to no project owns nothing. Falling back to the active project there shows one project's knowledge under another project's name; the fallback exists only for states with no directory at all.
- Settings has its own project selector and never activates a project, so reading another project's MCP servers does not relocate the rest of the app.

### Worktrees and git surfaces

- A secondary worktree is probed at its toplevel, not the active subdirectory, so worktree operations receive a valid root.
- A cached "not a repository" answer goes stale when a terminal or agent runs `git init`, and a cached "no commits yet" goes stale at the first commit. Opening the surface probes again; it does not poll.
- Repository discovery runs per opening because a submodule added outside the app leaves no event behind.
- A selected repository that no longer resolves is dropped and discovery runs again. Repositories that already failed a probe are not auto-picked again, which would loop probe and discovery.
- An established root keeps its own data and offers its submodules in the picker. Only a root with no repository auto-selects a nested one. That guess is not persisted and yields once the root has its own commit.
- A worktree whose creation has not finished looks dirty: its setup commands and initial git reset are still running. Surfaces that report uncommitted changes consult the pending state and show nothing instead of reporting bootstrap noise.
- A worktree whose setup failed never gets a model or agent catalog, because the server refuses its OpenCode requests. `useOpenCodeReadiness` reports it unavailable, so the pickers stop showing a spinner.

### Why auto-selection skips failed probes before picking

The rail can receive a whole batch of failed probes together. Selecting and clearing each failed repository in turn can exceed React's nested update limit (#8674). Auto-selection and the desktop and mobile pickers therefore exclude the same known failures while still allowing a repository with no answer yet. Only a selection actually cleared as stale stays excluded after its probe recovers.

### Every repository under a project root

`useProjectRepositories(root, { visible })` answers what a surface showing every repository at once asks: which repositories the root holds, each one's state, which have changes, and which is active. It builds on `useNestedGitDirectory` for the root probe, discovery, auto-select and stale-selection recovery, reads statuses through `useGitStore.fetchStatus`, and derives its answer in `lib/projectRepositories.ts`, which also exports the types of that answer. The selection store stays the owner of the active repository; the git store stays the owner of every status.

- The list is the root when it is a repository, then the discovered repositories in discovery order, then the active repository when discovery did not list it, so the active repository is always in the list.
- Discovery reaches the caller as one of `pending`, `failed`, `unsupported` (VS Code, which then answers with the root only), `not-searched` (the home folder) and `listed` with its completeness. A failed discovery is never an empty list.
- A repository's read state is `not-repository`, `unreadable` with Git's message, `read`, `failed` or `pending`, in that order of precedence. `read` means the git store holds a status, which it keeps through a failed refresh as every other git surface does. `failed` means the latest read this hook made of that directory ended and the store has no answer for it. A rejected read is such an end. A read with another one owed behind it records nothing, and neither does a read left behind for a newer one. A read the store dropped because a newer request for the same directory superseded it, as the Git panel's forced read of a fresh worktree does, has not failed: the hook asks again without force, which joins the newer request while it is in flight, and records a failure only when that ends without an answer too (three asks at most). It joins because the store does not say whether a silent status request is in flight: `isLoadingStatus` covers only the reads that show a spinner. The hook keeps the failure itself, per runtime and root, because the store records nothing for a failed read.
- The root's read state is returned as `rootRead` whether or not the root is listed, so a root whose read failed or that Git cannot read is told apart from one still loading. The hook reads the root on every path that reads repositories: when shown, on `refresh()`, on `retryDiscovery()` while the root is unknown, and on a hint. A root dropped from a read, because a hint or a mutation made the store discard the answer, is read again by the next of these.
- One repository's failure changes only that repository's entry.
- A nested repository is in exactly one of three sets, or in none when its probe says it is no repository: shown with its files (read, with changes), without changes (read, clean), or without a clean read (pending, failed, unreadable). The root is always in the first set when it is a repository.
- A repository's rows leave out the untracked `dir/` rows that are listed repositories, because those repositories are shown on their own. The row has to name the listed folder exactly: `api-gateway/` stays next to a listed `api`. A submodule's row has no trailing slash and stays: the pointer is the root's own change.
- `ahead` and `behind` come from the store's status. For a branch with an upstream every read counts them, except when the upstream's remote branch is gone: only a full read counts that branch's commits, and a light read shows 0. For a branch without one only a full read counts the commits ahead of its base, so after a light read they are the numbers of the last full read of that branch (`stores/gitStatusMerge.ts`; a detached HEAD shows 0 after a light read), and a commit made while the repository stayed clean and inactive shows only after its next full read.
- The hook returns `useNestedGitDirectory`'s answer whole beside its own, so a surface mounts one of the two: the desktop Git panel and mobile Changes mount this one.
- `activate(directory)` is an explicit pick: it persists like a choice in the repository picker and turns an automatic selection into a chosen one. It ignores a directory that is not listed. Which file actions call it is one rule for every surface, `activatesRepository` in `lib/projectRepositories.ts`: a stage or an unstage does, a discard does not (`components/views/git/DOCUMENTATION.md`, *Why a discard does not make its repository active*). A repository that becomes active, through `activate` or any other change of the selection, is read in full past the caches, so its header and sync state are current.
- Every listed repository is read once when the surface is shown, and again, past every cache, each time it is shown again. Hints that arrive while it is hidden start nothing; the read on return covers them. `refresh()` while hidden is paid the same way.
- A refresh hint without paths re-reads the repository that holds the hinted folder and every listed repository under that folder, so a hint for the root re-reads all of them. A hint with paths re-reads the repositories that own those paths and the listed repositories that contain them: a change inside a submodule changes the root's own row for it. A hint for a folder outside the root does nothing.
- Of the repositories a hint without paths names, only the root, the active repository and the repository that holds the hinted folder are read at once. The others are a sweep. Each runtime and root has one pace, shared by the consumers that mount it: what a sweep still owes, whether one runs, when the last one ended and how long it took. It is created with the first mounted consumer and released, timers included, with the last. Only a consumer that reads starts a sweep, one at a time. The next waits four times as long as the last one took, at most 60 s, and at least 30 s when the consumer that reads is `background`; the first after a quiet time starts at once. The pause counts whichever clock shows more time passed, because the wall clock can be set back and `performance.now()` can stand still while the computer sleeps. Hints in between only add the repositories the next sweep owes, so the last hint is followed by a read that started after it while a consumer keeps reading that runtime and root. A hint with paths, `refresh()`, activation and the return from hidden do not wait, and a forced read that starts anyway takes its repository out of what is owed.
- A sweep ends when its reads have ended, or after 60 s. A read that has run for 60 s is no longer waited for by later sweeps, so one read that never comes back does not slow the others for good.
- A repository re-read because of a hint for another folder is read past the caches: the hint invalidated only the folder it names.
- A directory has one read of this hook in flight. A hint, a first read or an activation that arrives meanwhile is remembered as one owed re-read, which starts past the caches when the running read ends; more of them change nothing. Three hints during a slow read therefore cost one more read per repository, and those reads never supersede each other. A first answer the store kept although it is outdated (`lastStatusFetch: 0`) is asked for again in the same turn.
- `refresh()`, `retryDiscovery()` and the return from hidden do not wait behind a running read: they start a new forced read at once, so a read that never comes back cannot block its directory. The read left behind starts nothing more and records nothing when it ends, and the store drops its answer.
- Hiding the surface starts nothing new. Its owed re-reads move to the shared pace, as they do on unmount and on a change of root or runtime, and its pause timer is cleared. The read on return covers them. A consumer that goes on reading the same runtime and root sweeps them; with the last consumer they are dropped.
- The record of what was asked and the record of failed reads hold listed directories only. A directory that leaves the list is dropped from both, so it is read again when it comes back. Once discovery has listed the repositories, a directory outside that list leaves the shared pace's debt too, so the badge reads it at once when it returns and does not wait for the sweep; a new root or runtime starts with both empty.
- Only status reads wait for the root's worktree to be created; discovery runs meanwhile. No probe and no status request goes out during the creation, and when it ends every listed repository is read.
- The model keeps the identity of everything a change did not touch: a repository object, each of the three sets and the discovery and root read states are the previous ones while their values are the same, compared field by field and, for the rows, item by item. A status landing for one repository therefore changes that repository's object and the sets it is in, and nothing else, so a row memoized on its repository renders only for its own change.
- The hook also returns what `useNestedGitDirectory` resolved (`gitDirectory`, `nestedRepos`, `repositoryOptions`, `unreadable`), so a surface that mounts it does not mount that hook a second time and run discovery twice.
- The hook polls nothing. Its only timers are the pause after a sweep and the 60 s limit on one.
- `background: true` is for a consumer that stays on screen while the surfaces come and go (the context rail's Git badge). It finds the repositories once per root, from the store's cache, and never rescans on mount. While a surface without the flag reads the same runtime and root, it starts no read and hears no hint, so a hint costs one round of reads however many consumers are mounted. When that surface stops reading it takes over without a refresh: it reads the repositories it has not asked yet, except those the shared pace owes, which wait for its sweep like the rest unless one becomes active. That sweep waits for a running sweep to end, and starts at least 30 s after the last one ended. A panel that starts to read does the opposite: it reads what is owed at once, past the caches, because a cached answer can be older than the hint.
- `countChangedFiles` adds up the rows of every listed repository. While discovery is still pending it leaves the folder rows out, because any of them may turn out to be a listed repository; the count therefore grows as answers arrive and is never above the final one.

### Keyboard, focus and window behavior

- Shortcut handling is scoped by surface: VS Code, the phone shell and the desktop app each receive only the chords their UI can act on.
- A completion key typed into an editable target is a deliberate sequence only when the prefix was armed from that same target. Otherwise it is typing and must not be swallowed.
- The focused built-in terminal takes `add_selection_to_chat` only with an attachable selection. It uses the same draft action as the toolbar button. A two-chord binding starts and finishes in the same focused terminal input, and shortcut suspension cancels it. Without a selection Ctrl+L reaches the shell.
- Terminal selection chords leave AltGr text to native input. The window owns a captured key's repeats until release, including after attachment moves focus to the composer. A release in the original terminal still reaches the surface to clear its key tracking.
- Double Escape from a chat's composer stops that chat's run; the first press arms the prompt and the second within three seconds stops it. An Escape already prevented was spent by the composer itself.
- The Shift flag follows `shiftKey` on every keyboard and pointer event rather than pairing Shift keydown with keyup, because a keyup can be swallowed. Window blur resets it.
- The mouse's Back and Forward buttons (`MouseEvent.button` 3 and 4) walk session history like `session_history_back` and `session_history_forward`. A press is consumed only when it moved through history, so at either end the browser's own Back still works in the web app. The phone surface leaves Back to its own handler, which closes the open drawer or sheet first.
- The document root never scrolls. Chromium still scrolls hidden-overflow ancestors programmatically, most visibly to reveal a textarea caret, so root scroll is snapped back to zero.

### Desktop and mobile platform

- Desktop window titles read `<project> | <instance> | OpenChamber`: the instance is always named, with translated `Local` for the built-in host, so the native Window menu tells local and remote windows apart, and the project tells windows on the same host apart. A Mini Chat or a detached panel window adds its own mark after the project (`<project> | Mini Chat | <instance> | OpenChamber`), so it never reads the same as the main window it came from. Saved host IDs take precedence over transport URLs, so relay connections keep their labels. Runtime changes refresh the title, and a failed host read keeps the last label for that runtime. Browser tabs carry no instance label.
- The tray and dock badge admit only sessions with a sidebar row. Sessions from unconfigured directories cannot be opened or cleared from there, and pending approvals follow the same rule.
- Tray status comes from the status map, not the session list: a session can have a live status before it appears in a list, and several stores can list it. A session is active when either the synced child stores or the cross-project map says so.
- The push visibility beacon renews "visible" every 20 s, inside the server's 30 s TTL, and its timer runs only while the page or app is visible: a hidden client sends nothing, so a backgrounded phone is not woken for it. In a browser each renewal checks visibility again, because focus can leave without an event the hook listens to.
- Push visibility on the native app follows `App.appStateChange`. Web visibility signals are unreliable in a WKWebView, where `hasFocus()` can report false while the app is active, which leaked push notifications.
- iOS grants `navigator.wakeLock` only inside a tap, so the native app uses its own idle-timer plugin. Android drops the wake lock when the app leaves the screen, so it is requested again on visibility.
- In-flight archive retries stay quiet and never open a trust prompt from a background pass.
- `useSafeAreaCollisionPadding` turns the `--oc-safe-area-*` tokens plus a margin into the collision padding of a floating popup. It reads them when the popup opens and again after a style or class change on the document root and after a window or visual viewport resize, and measures nothing while `active` is false. Select and `MenuPositioner` share it.

### Image object URLs

- `useBlobImageUrl` owns the object URL of the Blob it shows. One layout effect keyed on that Blob creates and revokes it, so a StrictMode double run or an unmount leaves no URL behind.
- A new Blob with the same bytes keeps the URL already painted, so the `<img>` keeps its element, its `src` and its decoded picture. A Blob of the same size and type keeps that URL while its bytes are compared; any other Blob gets a URL of its own.

## Decisions

### Why an image Blob with the same bytes keeps its object URL

Every echo of a sent message decodes its inline image into a new Blob: the optimistic part, the inbox echo and the history page each project the base64 again. A new object URL per Blob changed the `src` and the `StatusImage` key, so the bubble's image was remounted hidden behind the loading placeholder for a few frames after every echo. Carrying the previous Blob over in each sync write path was rejected, because a message's parts are written from many paths (event reducer, inbox merge, history page, send confirmation), and any path that missed it would bring the blink back. Comparing bytes in the one hook that turns a Blob into a URL covers them all. While the component stays mounted, the first Blob stays alive behind the kept URL as well as the store's copy.

### Why the chat timeline uses gesture generations and not timer windows

Timer windows had to infer whether a scroll write came from the hook or the user. A generation counter records the user's gesture directly, so in-flight automatic movement can abort on its next frame. This removed the guard, settle and entry-stick timers.

### Why a form whose tool call ended no longer holds the turn

The permission and form indicators take priority so the user can answer a blocking prompt. Using the mere presence of a form as a hold kept the status idle after the tool call had ended, which took Stop and Queue away from a running turn (#5391).

### Why the queue falls back to the trailing assistant message

A missed busy event leaves no status entry while a turn still streams. The trailing in-flight assistant message is live evidence of that turn, so the queue treats it as busy and drains when the message completes or an idle status lands.

### Why Settings drops an outdated answer and does not queue its requests

A Settings section's requests can reach the server in either order, so the answer that arrives last can be older than what the server stores. Sending them one at a time would order them, but then a request that never answers holds every later save, read and command run, and a run queued behind a save starts after the user switched projects or closed Settings. Waiting for the section to go quiet before reading has the same flaw on screen: one request that hangs hides every later save until Settings is opened again. Reading right after a save whose own answer may be outdated costs one more read per overlapped save.

### Why Settings reads a project without activating it

Selecting a project in Settings used to call `setActiveProject`, which moves chat, sessions, files and git. Reading another project's MCP servers silently relocated the user, so Settings keeps its own selected project and leaves activation to the rest of the app.

### Why a chat draft never inherits the app's project directory

The chat root is managed by the server and is not the project the user was last in. Inheriting the active project exposed its files, commands and skills inside a managed chat. Until the server names the root, the draft has no directory.

### Why the native app uses `appStateChange` for push visibility

`document.visibilityState` and `hasFocus()` are unreliable in a WKWebView. The app reported itself hidden while foregrounded, and the server's focus gate stopped suppressing push. The shell event is authoritative.

### Why local TTS splits only the first chunk at a clause boundary

A long opening sentence delays the first audio. Splitting it at a comma or semicolon helps only there; clause splits inside every sentence chop prosody, and later chunks are hidden by playback of the previous one.

### Why the timeline loads a message link until the message or the history start

A link is an explicit request, so a typo or a reverted message has to be ruled out rather than silently leaving the reader at the end. A remembered reading position is a convenience and stops after a few history batches.

### Why `useOnDemandComponent` exists instead of `React.lazy` and `Suspense`

React keeps content that replaces a fallback hidden for at least 300 ms. Loading the module before rendering shows no fallback, so the first open of an on-demand surface is not held back. `preloadableComponent` does the same for the side panel views, which also load on hover: a view that has already loaded is in the panel's first commit.

### Why the provider logo glob is failable

Vite rewrites `import.meta.glob` at build time; a runtime without that transform, such as the Bun test runner, throws on the call. When the glob is unavailable, the source lookup still resolves a remote URL. Mounted logos subscribe by that URL through `providerLogoCache`; speculative preloads only warm bundled assets.

### Why brand aliases stay out of the extension logo lookup

Brand names users give custom providers (`GLM`, `Grok`, `Kimi`) only pick the app's own artwork. `providerLogoIds` leaves them out, so an extension's logo for `glm` is not replaced by one it ships for `zhipuai`.

### Why nested repositories are read light, and full only where their files are shown

A full status costs about 300 ms per repository and a light one about 55 ms, for a clean repository too, and the server reads four at a time. Measured against a live instance (Apple M1) on a root repository with 26 nested repositories of about 620 tracked files each, 3 of them with changes:

| Read of all 27 | Requests | Time |
|---|---|---|
| Refresh, every repository full | 1 `status/batch` | 2.2 s |
| Refresh, every repository light | 1 `status/batch` | 0.5 s |
| Refresh, the root and the 3 with changes full, 23 light | 2 `status/batch` | 0.7 s |
| First read, every repository full | 1 probe, 1 `status/batch` | 2.4 s |
| First read, the root full, nested light, then full where the light read found changes | 1 probe, 2 `status/batch`, 2 single reads | 1.0 s, every repository's changes known at 0.8 s |

The reads of one tick already share a request: `lib/git-status/batch.ts` puts every read of the same mode into one `POST /api/git/status/batch`, and the repository probes into one `POST /api/git/projects`, so this hook adds no batching of its own. Two modes mean two requests, which is the transport's limit of concurrent status requests.

So the hook reads in full only what shows file rows with line counts or drives the commit box: the root, the active repository and a repository whose status in the store already has changed files. Every other nested repository is read light, and a light read that finds changes is followed by one full read of that repository. A hint arrives after every agent tool call that changes files, so the steady cost is what matters: 0.7 s of server work against 2.2 s. The rejected alternatives are a full read everywhere, which triples the cost for line counts nobody sees, and a light read everywhere, which leaves the file rows without line counts and lets a later light read keep stale ones (the store keeps the previous `diffStats` when a light read brings none).

### Why the re-read of the other repositories is spaced out

A finished shell, execute or file-change tool call sends a hint without paths for the session's folder, also when it changed nothing. When that folder holds many repositories, one call reads them all again. Measured on a Windows desktop with 113 repositories below the project, while agents worked: 808 git processes started in 90 s, in bursts of up to 30 a second with almost none in between, the first at least 19 s long. The Git panel had never been opened there: the badge alone caused it. Before the pacing, in a Linux sandbox with 60 clean repositories, ten shell calls that changed nothing started 1,882 git processes with only the badge shown, against 113 without it. A pause of four times the sweep's length leaves the sweeps at most a fifth of the time while a round takes under 15 s; above that the 60 s cap decides, and a 20 s round takes a quarter. A small project behind an open panel still sweeps every few seconds (26 repositories at 0.7 s a sweep: at most every 3.5 s). The badge only shows a count, so it waits at least 30 s however short the round was: rounds under a second would otherwise follow almost every call. The root, the active repository and the one the agent works in do not wait, because they are the ones on screen and the likeliest to have changed.

### Why the rail's reads yield to an open surface and are not shared with it

The rail and the Git panel each mount `useProjectRepositories` for the same root. A hint re-reads every nested repository past the caches, and a forced read is never joined to another, so two owners that both hear a hint read every repository twice. Measured in a live instance on a root with 26 nested repositories, status requests and repository reads per root hint:

| State | Before the rail counted every repository | Now |
|---|---|---|
| Panel closed, badge hidden by the Work Status card | 1 request, 1 read | 1 request, 1 read |
| Panel closed, badge shown | 1 request, 1 read | 2 requests, 27 reads |
| Panel open | 2 requests, 27 reads | 2 requests, 27 reads |
| Panel open, the rail reading too (no yielding, in a test of 3 repositories) | | 4 requests, 5 reads against 2 and 3 |

So the owner with `background` stops reading while another owner of the same runtime and root reads (`shownScopes`), which is the same gate that stops a hidden surface. The rejected alternative is one ledger shared by every owner of a root: it also has to share which reads failed and which owner hears a hint, for a second consumer that only needs a number. Only the sweep pace is shared. The rail's reads do not go through `lib/background-network.ts` either: that gate admits two tasks at a time, which would split one `status/batch` of 27 into fourteen requests.

### Why old worktree archive failures retry quietly

One toast per failing worktree is enough. A background pass also never opens the trust prompt, which belongs to a foreground action.

### Why the tray counts only sessions with a sidebar row

A session without a row cannot be opened or removed from the tray, and its dock count could never be cleared. It would also take one of the tray's limited slots.

### Why the tray reads the cross-project status map and not `/session/status`

The per-directory endpoint creates an OpenCode instance for every directory it is asked about. The host's seeded map covers the same startup gap without those instances, and live events keep it current.

### Why agent memory is keyed by project and not by session directory

A worktree session directory is not where memories are stored. The sync resolves the session to its project first, using the same authority as the Project notes panel; keying by the worktree path files memories under a project nothing reads.

### Why a failed model-list request keeps the previous answer

An empty list reads as "nothing available" and leaves a restored walkthrough picker broken. A transport failure is not an answer, so the known list stands until a read succeeds.

### Why one clock drives every live readout

Independent timers drew a frame per indicator. One clock groups updates in the same frame. Its two intervals divide evenly, so a counter beside a spinner updates on every fourth beat. The compositor plays the activity glyphs and the browser plays the shimmer mask, both without this clock (`components/ui/DOCUMENTATION.md`).

`document.visibilityState` is unreliable in a WKWebView and desktop windows run with background throttling off. A surface kept mounted while hidden pauses through `PauseClock`. The chat column includes document visibility in that signal. A voice conversation keeps the live parts running while the clock pauses.
