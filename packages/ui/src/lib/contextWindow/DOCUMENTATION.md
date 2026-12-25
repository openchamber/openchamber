# Context panel window

## Ownership

This module owns the mode where a main window's context panel lives in a
window of its own: which window is which, what the main window hands the
panel window, and how the panel comes back. The panel window's layout is
`components/layout/ContextWindowLayout.tsx` (picked by `WindowLayout.tsx`);
the zone frames and surfaces are the layout module's
(`components/layout/DOCUMENTATION.md`). The desktop shell owns the native
window: `packages/electron/context-window-controller.mjs` and its pure
helpers in `context-window.mjs`.

A panel window is the regular app page opened with `?contextWindow=<owner id>`
(`role.ts`). The owner id is the main window's id, kept in that page's
`sessionStorage`, so a reload keeps it; a duplicated browser tab that copied
it is told `owner-taken` and makes a new one. Desktop opens a `BrowserWindow`
with the owner's runtime; the web opens a same-origin popup with
`window.open`. VS Code and the phone layouts have no entry point.

## Invariants

- One routing rule. While a main window is detached, every store action in
  `ROUTED_CONTEXT_ACTIONS` called there runs in its panel window instead
  (`routing.ts` wraps them when the store is composed). A new action that
  opens something in the context panel, changes what it shows, or decides
  from the panel's state what to do (`toggleContextPanel`) joins that list;
  an entry point that writes or reads panel state any other way talks to the
  main window's hidden copy. A forwarded call returns null, because a tab id
  it would return belongs to the other window. `showSharedContextPanels`
  is not routed: the rail of the window that holds the panel calls it, and a
  detached main window has no such rail.
- The owner queues forwarded actions until its panel window says
  `panel-hello`, and again after `panel-gone` while a panel window reloads,
  so a click during startup or a reload is not lost. A panel window that
  does not say hello within `PANEL_START_MS` (first start) or
  `PANEL_REPLY_MS` (after leaving) gives the panel back: the owner closes
  the popup it holds and runs the queued actions on its own panel.
- A guest open with a tab or item uses a request and reply on the same channel.
  The panel window checks the followed directory and runtime before it opens,
  and an item requires the same extension installation there. An item request
  waits for the detached catalog to load and then checks its target again.
  If opening throws, the panel returns a failure without waiting for the owner's timeout.
  A timed-out request is dropped, not replayed when the panel returns.
- Opens the user asked for raise the desktop panel window without taking
  focus from the chat; opens an agent makes in the background
  (`openAgentBrowserTab`, `reveal: false`) and closing calls do not.
- The panel window follows its owner live: project on screen, session or
  draft, and the composer address (`follow` messages). Switching to a draft
  first clears the session through `setCurrentSession(null)`, which retires
  a session admission still in flight. `useEffectiveDirectory` returns the
  followed project in the panel window. Comments made there land under the
  composer address, so in the owner's composer; files for the composer (an
  annotation's screenshot, an image pasted into a comment) go to the owner
  over the channel, because the panel window has no composer. So do Add
  Selection to Chat and a received page's Ask agent, through
  `sendToOwnerComposer` (`ownerComposer.ts`; `pending-text`,
  `ask-about-page`). Only the page id and display metadata travel with the
  destination. The owner checks the runtime, session and draft before adding
  the page, and opens a draft itself when no chat is active.
  That call is explicit at those two entry points: the
  panel window's own composers (a pinned chat, a draft a conflict dialog
  opens) keep writing to its local stores. For the same reason
  `focusChatInput` there sends `focus-composer`: the owner focuses its
  composer and raises its own window (`desktop_focus_window` on desktop; on
  the web the panel focuses `window.opener` inside the user's gesture), so a
  comment saved with Enter in the panel window can be sent with the next
  Enter. The panel sends it only while it has focus itself, so an attach that
  finishes after the user switched to another app does not pull them back.
- An extension in the panel window that opens a session (`openSession`,
  with or without a message anchor) asks the owner over the channel
  (`open-session`), because the transcript is the owner's; the extension's
  call settles when the owner answers (`session-opened`), with the owner's
  error when it could not open the session.
- The owner confirms an `open-session` request (`session-opening`) before it opens the session, because it may ask about unsaved changes first. The panel window then waits as long as the user takes, unless the owner closes or reloads. The answer has a channel of its own: if the login expires while the owner asks, the login screen replaces the main layout, which ends the question and closes the owner's channel. A request that isn't confirmed within `OWNER_REPLY_MS` fails. It expires shortly before that (`expiresAt`), so a main window that was frozen doesn't open the session after the panel gave up.
- Continue as its own session asks the owner to open the copy and retries on `NO_SESSION` while the copy becomes available. If the owner can't open it, the copy opens as a chat tab in the panel window. In either case the panel's selection follows the owner. `/fork` and Fork from here select the copy in the panel window that made it.
- Before the owner sends or queues a message with comments, it asks the panel
  window to save the comment edits open there (`save-comment-edits`) and takes
  the saved texts from the answer (`comment-edits-saved`), because the shared
  storage may arrive later. A refusal, such as an emptied edit, holds the send.
  A closed panel window is not asked, and one that does not start
  (`comment-edits-saving`) in `COMMENT_EDITS_ANSWER_MS` does not block the send.
  The request expires shortly before that (`expiresAt`): a panel window that was
  frozen must not save after the send, since its older comments would overwrite
  the newer ones in shared storage. Once started it gets longer, because an image it attaches is read by the owner
  first.
- The panel window's zone layout is its own. It persists placement, zone
  sizes and its tabs in `openchamber.context-window.v1` (`storage.ts`), never
  in `ui-store`, so `followZonePlacementOfOtherWindows` never carries its
  moves to a main window, and it does not run that follower itself. Shared
  preferences it changes are merged into the stored `ui-store` field by
  field, because a full write would put back what another window changed
  since, and sent to the owner (`prefs`), whose next full save would
  otherwise put the old value back. Placement and sizes are written only
  when this window changed them, so a tab change in one panel window does
  not undo another's layout; each panel entry also keeps the placement its
  tabs were shown under, which the return reads. Entries keep comparison
  targets of other worktrees for the live handoff; a restore after a restart
  drops them, as `ui-store` does.
- Its `bottom` zone is the center column, where the main window has the
  chat. A surface it has never placed starts there (`panelWindowPlacement`;
  extension surfaces when the catalog lists them, `useContextWindowPanel`);
  one the user moved anywhere is written down explicitly, right included.
- Detaching carries what the main window showed into the panel window, and
  closes the main window's zones; closing the panel window carries what it
  showed back (`carryShownSurfaces`) and drops its entry. Tabs travel per
  owner (`panels[ownerId]`), so two main windows each keep their own panel.
- The main window can raise its panel window (`showContextPanelWindow`:
  the desktop shell focuses it, the web focuses the popup, found again by its
  window name after a reload of the main window) and ask for the panel back
  (`bringContextPanelBack`): it sends `return`, and the panel window answers
  as its own return button does, so the panel comes back with what that
  window showed. A panel window that is not ready, or does not answer within
  `PANEL_REPLY_MS`, is returned from the owner's side and told to close.
- Closing the panel window ends the mode. Desktop reports it through
  `openchamber:context-window-closed`; the web checks the popup it holds
  right after `panel-gone`. The return button sends `panel-returned` first,
  so it is immediate everywhere. A main window that closes takes its panel
  window with it.
- Desktop reopens the panel window after a restart when one was open at
  quit. The shell keeps the owner ids of open panel windows
  (`desktopContextWindow.owners`) and hands them once per app run to the
  first main window, which takes the most recent entry among them, so the
  tabs of a panel closed with its main window never come back.
- A runtime switch in the owner closes the panel window, which talks to the
  old server; the panel comes back to the owner.

## Decisions

### Why the same app page and not a smaller entry

The panel's surfaces need the whole app underneath: sync, runtime APIs,
terminals, browser control, extensions. A page of their own would rebuild
that bootstrap and drift from it. In the panel window, `useRouter` neither
reads nor writes the URL, and the last-session restore does nothing: the
session comes from the owner.

### Why forwarded store actions and not mirrored state

The panel window keeps a normal store and runs the same actions a main
window runs on its own panel, with their side effects (terminal and file
stores). Mirroring the main window's panel state instead would need two-way
merging of tabs, zones and those side stores, and the main window would
still have to own a hidden copy of every surface.

### Why a BroadcastChannel and not the desktop shell

The channel works the same in the desktop app and in a browser, between
same-origin pages. The shell only does what a page cannot: open and raise a
native window without a user gesture (restore), and say when one closed.

### Why a guest open waits for the panel window

The owner's hidden store cannot tell whether the chosen tab or item reached the
visible panel. The panel window applies the destination in its own stores and
reports the result. Direct and local windows can give the same server different
runtime names, so the channel compares their actual HTTP endpoint. Relay
windows keep the saved host identity, since different hosts can use one relay
address. A direct owner opens its detached window with the active URL and
headers. A relay owner names the saved host. If the detached bootstrap verifies
and selects that host's direct route, it can still answer under the same saved
host identity. The item gets the receiving window's local store key.
