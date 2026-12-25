# Browser panel

## Ownership

This module owns the rendered browser panel, its navigation lifecycle, agent-action integration, focus protection, viewport layout, server picker and annotation-to-composer handoff. Browser policies, transport and annotation protocols belong to [the browser client library](../../lib/browser/DOCUMENTATION.md). The Electron shell owns guest sessions, proxy setup and page input.

## Invariants

- `directory` identifies the panel and composer destination; `siteDirectory` identifies the browsed folder, history and servers. They can differ while a draft shows an isolated space.
- A space's view attaches only after the shell configures its in-memory session proxy, including for saved public addresses. Its partition name matches the shell's contract, and external-browser opening stays unavailable because that browser lacks the space's proxy restrictions.
- Agent tabs use their own persistent profile unless the user enables shared logins. Links opened from an agent tab retain its owner, so they retain its profile and stay outside the user's tab strip.
- A webview's initial URL is captured once so prop updates cannot reset page-owned history.
- Effects that attach webview listeners depend on the mounted element in state. A stable ref alone cannot signal that the element appears after the effect first runs.
- Navigation status reflects main-frame results. A terminal failure survives a later stop-loading event, and `about:blank` cannot turn an empty or unattached view into a ready page. Crash-recovery state survives element reattachment so repeated crashes cannot reset its budget.
- Desktop history records successful loads and page titles. The display-only iframe records requested addresses because it cannot inspect the page's navigation or title.
- Agent action callbacks read current viewport state through a ref. Snapshots identify their viewport and include a bounded, per-document warning/error record so page failures and layout differences are visible to the agent.
- An action the agent was told failed does not run afterwards. The panel runs agent actions one at a time (`actionQueue.ts`) and each carries the moment the server stops waiting for it: a queued action past it is refused at its turn, so is one whose wait for the view or for the page to settle ended past it, or an upload whose files were staged past it, and input is dispatched only before it (the drawn stage's deadline is the earlier of its own and the action's, and a click, hover, drag, select, scroll or upload whose target was found after it is not sent). A request without that moment, from an older server, has no deadline. Input already dispatched and what the shell does with it are not taken back, and an agent that aborted its call is not told to the panel.
- Only the current annotation run changes panel state or attaches its result. Cancellation also reaches an overlay still starting, and leaving the tab clears overlays and live style overrides.
- Annotation dictation belongs to the field recordings (`components/dictation`). Closing the panel finishes it into the overlay, which keeps its page while hidden. A page that navigates or a closed tab finishes it too, and since its comment box is gone, the text becomes an annotation without marks in the chat the annotation was for; with no chat it stays in a notice with Copy. Only the user's own Escape or Annotate toggle discards it. Delivery is confirmed by the overlay, so text sent to a settled one is kept as well. The text has one owner: the overlay takes it and ends the recording in one step, and its reply says whether an Attach was queued. A queued Attach owns the text, and a closing window waits for it, because it carries the marks; only when it did not happen, or when a window closes with no Attach queued, does the text go to the chat by itself. Transcript delivery precedes the idle-state message; a failed recording leaves a waiting submit unsent for review. Model-download status appears in the overlay while recording continues.
- A frame annotation captures only the visible area clipped by the window and scrolling ancestors, after overlay teardown and repaint. Hosts without desktop capture attach the annotation without an image.
- A rendered page in a pinned chat attaches its comment and screenshot to that column's composer and returns focus there. The main chat and standalone panels use the published main composer address, including its expanded `/btw` fork.
- A sign-in request the shell forwards for a tab's page shows as a form over that tab's page, one at a time, and the page waits for its answer. A navigation the page commits cancels the requests still open, because the page went on without them; closing the tab cancels them too.
- A certificate warning belongs to the webview with the pending load. It takes focus on Cancel when shown in the active tab. Trust requires 500 ms of tab visibility and window focus. Stopping the load or starting a new cross-document main-frame navigation dismisses the warning. Electron main owns certificate decisions; display-only iframe runtimes have no prompt.
- While the desktop pane shows a failed tunnel, the view behind it still holds the previous page. Back and Forward are disabled and Reload retries the failed address, so no toolbar control acts on a page the user cannot see.
- `useLatestBrowsableUrl` gives the desktop webview the same guarantee: opening a tunnel can take longer than a later address, so only the latest request moves the page. The device bar keeps a typed width or height as a draft until blur or Enter, because a size clamped on every digit could not be typed.
- Iframe tunnel resolutions are generation-scoped. A later navigation, return to discovery or teardown invalidates an older resolution so it cannot replace the selected page.

## Decisions

### Why a pinned chat's annotation reads the column's comment-composer scope

A pinned column never publishes its composer address (`useComposerInlineContext` skips it), so the published address always belongs to the main chat or its `/btw` fork. A rendered page in a pinned chat therefore reads the scope its column's comment composer registers, at attach time, and builds the screenshot's draft identity from the same runtime, directory and session the pinned composer uses. A read-only pinned chat has no composer, so it has no scope and the annotation is refused before the overlay starts.

### Why the sign-in form covers the tab and not the window

A page in a background tab or an agent's tab can ask for a password while the user works elsewhere. A window-wide dialog would block the app for a page the user is not looking at, so the form sits over its own tab's page, as a browser's prompt sits over its tab, and waits there until the user opens the tab.

### Why the iframe exposes fewer controls than the webview

Cross-origin iframe pages are opaque to the app. Inspection, console and page annotation controls require the Chromium host and stay absent on the display-only fallback.

### Why the iframe's loading strip ends at the frame's `load`

`load` is the only loading signal a cross-origin frame gives the app. The strip blinks from a frame's mount to that event, the browser's signal that the page has loaded; it does not promise that every resource is done, since lazy-loaded images and similar requests do not hold it back. Navigation inside the frame never starts the strip, and a page that keeps working after `load` (dynamic imports, top-level await) shows none, because no event reports either. WebKit fires no `load` for a frame whose load fails (a refused or reset connection), so the blink is bounded: after `FRAME_WAIT_MS` on the shared clock the strip turns static and dim, which says neither loaded nor failed, and the frame keeps loading. The quiet strip stops listening to the clock, so a page that never loads costs no ticks. A late `load` still clears it. The loading state lives in `BrowserFrame`, keyed like the frame, so Reload or a phone tunnel reload mounts a new frame with a fresh wait, and Home unmounts the frame so the next page opened starts one too; comparing the key with the last loaded one would call a frame that remounts at the same address loaded. Reload never turns into Stop here, because a cross-origin frame's window refuses `stop()` from the app. The mobile drawer pauses the shared clock while Preview is hidden, so a waiting strip does not tick in the background; the frame stays mounted and shows its current state when Preview returns. The Chromium webview keeps its own static strip and Stop, driven by the webview's loading events.

### Why the webview mounts with its resolved source

A background view can lose an imperative initial navigation or ignore a later source mutation. Tunnel resolution completes before the element mounts; a failed resolution supplies a blank source with an explicit error so the panel can finish mounting without loading the wrong machine's page. A tab opened from a page's link is the one exception: `src` cannot carry a referrer policy, so it mounts at `about:blank` and loads its address with the page's referrer once the guest is ready ([why](../../lib/browser/DOCUMENTATION.md#why-a-tab-opened-from-a-link-loads-after-dom-ready)).

### Why opening waits for both loading and rendering

Lazy chunks can replace a splash after loading completes, so agent answers wait for page quiet as well as document readiness. The waits are bounded inside the server action budget, with an app-side timer for pages whose own timers stop; a continuously loading stream can return `settled: false` without making the open fail.

### Why hidden actions reveal the stage through styles

Hidden, clipped and off-window webviews can lack a composited surface and fail capture with `UnknownVizError`. A fixed, transparent stage inside the window provides a drawable surface without moving the node, which would reload its webview; input additionally enables pointer events underneath app content so cross-origin presses reach the page without exposing it to the user's pointer.

### Why macOS fixed viewport screenshots hold the last preview frame

A fitted preset can shrink the guest raster before capture on macOS. There, a visible fixed viewport holds a decoded frame at the live fitted scale while Chromium draws the guest at native scale and captures the full viewport. The capture override and the preview scale are separate properties, so a resize updates the visible frame without changing capture scale. The frame stays until the guest redraws at the current fit. Windows uses the regular fitted capture: unscaling can clip or repeat viewport edges even when the JPEG dimensions are correct. Other platforms retain the regular path as well. Switching viewport or closing the guest aborts the capture; fixed viewport captures also abort when their tab is shown or hidden, since the original stage setup no longer applies. An aborted capture cannot return a late JPEG.

### Why frame waits distinguish a stopped compositor from a busy thread

Capture and real input require 2 drawn frames. A timely interval with no frames reports that drawing is unavailable; partial frame progress or a late timer restarts the wait because either can occur while the app is still drawing.

### Why agent input preserves user focus

Focus emulation keeps page pickers and clipboard operations working while the user types in the app. If emulation is unavailable, real focus is held only during input and released before navigation waits; focus the user already placed in the page, or deliberately moves during the action, remains theirs.

`browser.type` and `browser.press` are the exception: they always hold real focus on the page, in a hidden tab too, because Chromium sends keyboard input to the focused widget even under emulation, so emulated focus let typed text land in the chat composer. The hold starts once the input stage is drawn and ends when the action finishes or its deadline passes, then focus returns to where the user had it when the hold started; keys the user types meanwhile go to the page. The shell sends each key only while the page still holds the window's focus, whether or not the app window is the active one, so typing works while the user is in another app and stops once focus moves to the composer. A window has one keyboard focus, so keyboard actions in different tabs of one window take turns: the next one takes focus only after the previous one released it, and an action whose deadline passed while it waited never takes it. The rejected alternative is keeping emulation for keyboard actions, which reports success while the text goes elsewhere. This stays until the browser moves to its own `WebContentsView`.

### Why keyboard input carries one deadline

The keyboard action's drawn stage owns the deadline (`usePageDrawn`) and passes it explicitly to the page driver, so the driver's own dialog check cannot open a fresh one; the driver refuses to focus a target once it passed, and every step of a keyboard action (the `Delete`, the inserted text, the optional `Enter`) carries that same time, and the shell refuses any key event past it, a key release included. A timed-out action keeps running in the background, and a later action may have focused the page again, so a per-step deadline or a focus check alone would let its late input type into the next action or the user's draft.

### Why an action the agent stopped waiting for is refused before it starts, and not cancelled

A step that is already running cannot be taken back: a click the shell is dispatching, a page load, a wait for the page to settle. Racing the whole action against its deadline would answer sooner and leave the action running, which is the same bug one level up. The checks sit where nothing has happened yet: when the action leaves the queue, after the long waits that come before input, and after the target is found, right before the pointer, the option, the scroll or the files are sent. The wait for the page to settle after the dispatch is not checked, because refusing there would report that an action did not run when its input did. The shell's pointer operations take no deadline of their own (its keyboard operations do), and the guard lives in the renderer, so a shell older than the UI the server serves keeps working: no field crosses the IPC.

### Why the focus guard extends beyond the action

A navigation started by an action can autofocus after the action returns. The guard remembers the initial deep active element, checks window blur on the next task because guest focus can skip app `focusin`, and protects app focus through the settling interval.

### Why agent dialogs are enabled before document readiness

A dialog opened during loading blocks `dom-ready`, so waiting for readiness before answering it deadlocks. Dialog handling begins with an attached view, runs actions serially because answers belong to the whole tab, and rejects blocked non-snapshot actions before focus emulation; default rejection avoids holding the user's window open as a sheet.

### Why viewport changes wait before answering

The device bar opens when the agent changes layout so the new size is visible to the user. Resizes and input-triggered navigations get time to land before the response, keeping the next snapshot tied to the resulting page.

### Why fill-mode page width is pinned during layout motion

Every webview resize waits for the guest process to paint and can stall the app's animation. Width is pinned before the first animation frame, takes the known final size when growing, and grows in spare-width steps only when necessary; the observer rechecks a target published a render late, while the bottom zone's height never becomes a width target.

### Why dragging catches up at short rests

A drag has no known final width, but holding an old width until release looks broken and resizing on every pointer frame stalls movement. The page catches up after a short rest and publishes stage size when layout settles; explicit device viewports keep their chosen layout size and only change visual scale.

### Why gateway waiting has a separate short budget

A listening gateway can return a 5xx while its app starts. Waiting applies only before the first good load and stays short so genuine build failures become visible; the probe uses HTTP status rather than site-specific error-page text.

### Why error pages wait only while a project action runs

A local proxy such as portless listens before the app behind it and answers 404 until the app registers, so the page loads and never fails. The webview's own document status, from `did-navigate`, covers `*.localhost` names the host probe refuses. A 404 is also a real app's answer, so it is retried only while the action that opened the page runs and for at most 2 minutes; without the cap, an app whose start page is a 404 would reload for as long as its action lives.

### Why gateway probes use the original host address

Probing runs on the server, where a client's ephemeral tunnel port has no meaning. Isolated-space addresses are also outside the host's probe boundary, so their loaded pages count as served without a host probe.

### Why retry visibility preserves the waiting state

Agent-owned or agent-driven tabs count as watched even in the background, and a running project action can still be bringing its server up. A paused retry and a navigation in progress keep the waiting screen to prevent flashes of the error page; restored-load classification persists across visibility changes until its actual settled load is accounted for.

### Why redirect recovery has a per-address budget

Links can be retunnelled before navigating, but redirects are already loading when reported and recover through their failure. Each address recovers once so a genuinely missing port fails; an explicit user request resets that budget while an automatic retry preserves it.

### Why the server picker polls only while shown

Servers start seconds apart, so one discovery snapshot is insufficient. Each poll inspects listening ports, making hidden-panel polling wasteful; a stopped space yields an empty list without requesting it and resumes discovery when the space runs again. Discovery failure remains distinct from an authoritative empty list.

### Why announced servers bypass hidden-port filtering

An announcement represents a server the user just started and makes that port relevant. Servers outside known projects remain behind the hidden-list affordance, and opening a candidate clears its announcements so old offers do not remain behind the loaded page.

### Why only the server list scrolls

A centered column that overflows can clip its own top beyond scroll reach. Keeping the surrounding panel fixed and letting only the shrinking server list scroll preserves access to every row; unavailable rows use `aria-disabled` so their explanatory marks retain pointer tooltips.

### Why address suggestions select on pointer down

Address-field blur closes the list before a click can select a row. Pointer-down selection preserves the choice; the toolbar owns keyboard selection, resets it when the address or focus changes, and cycles through an unselected state so the typed address stays reachable.

### Why annotation images attach before prompt text

An upload can fail, so the prompt describes only an image that actually landed. The screenshot belongs to the annotation row, and the user's comment stays in the draft's editable text; the completed draft is accepted as written because the overlay is already gone and refusal would lose the marks and comment.

### Why frame annotations probe and tear down without waiting for a reply

A navigated frame or a page whose CSP blocks the bridge can never answer, so startup has a bounded probe. Cancellation posts teardown before disposing the listener because a departed page cannot acknowledge it; Escape also works from the app because focus can leave the page.

### Why microphone levels bypass the transcript queue

Transcript and state messages require ordering, but microphone levels become stale while queued. A level send already in flight is allowed to finish while new samples accumulate into the next peak, bounding traffic without delaying the transcript.

### Why overlay dictation has a narrower shortcut contract

The overlay matches physical letter and digit keys in a single chord, so other shortcuts remain unavailable there. VS Code has no OpenChamber dictation server behind its bridge and exposes no annotation microphone.

### Why mobile Back uses a frame-history guard

The opaque iframe's internal history belongs to the WebView and takes priority over leaving the preview. Walking off the guard triggers the preview's own history step; the handler avoids reading the reported state because WebKit can report the departed guard's state after crossing a full load. Reload resolves a phone-local tunnel listener again because background suspension can reclaim the previous listener.
