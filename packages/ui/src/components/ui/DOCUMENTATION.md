# Shared UI primitives

## Ownership

This folder owns runtime-independent controls and their Base UI integration, including dropdown focus and dismissal. Feature-specific model filtering belongs to `components/model-picker`.

## Invariants

- A root dropdown opened by keyboard or controlled state stays open when the pointer leaves its popup. Hover dismissal applies only to a dropdown opened by trigger hover.
- Escape, outside presses, item selection, and window blur retain their normal dismissal behavior. Submenu hover behavior stays with Base UI.
- An open dropdown whose content changes (a filtered picker list, items that arrive late) eases into its new height (`useHeightMorph` in `DropdownMenuContent`); the edge facing the trigger stays where it was in every painted frame.
- Each opening has its own hover-dismissal eligibility; closing clears it.
- Command palette recent sessions and session-name search share the session
  admission filter. Their raw global cache remains complete; registering a
  destination updates the open palette through its project/worktree subscriptions.
- Command palette extension entries (session actions, slash commands) are
  search-only and run what the session header menu and the composer run: a
  session action needs a current session and reads it when picked; a command
  waits in the main composer for its argument and is sent by the user. The
  palette and the slash menu drop the same reserved names
  (`reservedComposerCommandNames`). An entry's `keywords` (the extension's
  name, a command's description) find it too, ranked below entries the query
  matches by their own text, so "task" lists the command `/task` before an
  action of the Task Board extension, and the highlight stays on the title.
- The command palette is its input and one list: no filter chips, tabs or
  typed flags, and nothing kept between openings. Text such as `project:foo`
  is searched as it is typed, and Tab keeps its default behavior.
- A file query that starts with `/`, a Windows drive, `~/` or `./`/`../` lists
  that directory in a Files group placed first, without hiding the other
  groups. Relative queries resolve against the active directory; `~` resolves
  against the home folder. The list holds the current folder's directories
  and files, narrowed by a subsequence match on the entry name (directories
  first with no prefix), and shows hidden and gitignored entries by the Files
  tree's settings. The other groups keep searching with the same query, and
  the list falls back to the project when no path entries match. Picking a
  directory replaces the query with its path and a slash; picking a file runs
  the same open check and opens the file in the context panel. Path lookup
  needs an active directory; with none, only the project search runs.
- With a query the list has a Sessions group (active sessions, by title,
  project, worktree or folder) and right under it an Archived group (archived
  sessions, by title only, three at most). The other name groups sort around
  them by their best match, and Messages comes last.
- Message hits are a preview of three; "Show all" opens a view of message hits
  only, for the same query, with paging. Escape, Backspace on an empty input
  and the Back row return to the full list, and a second Escape closes the
  palette. The view is local state and resets on every opening.
- The palette asks for message hits of active and archived conversations alike
  (`lifecycle: 'all'`) and lists a hit only when its folder passes the session
  admission filter. A hit is marked archived when the archived-session cache
  has its session; the active cache clears a stale mark.
- A second request asks for archived conversations alone
  (`lifecycle: 'archived'`). Its hits that the first request has not listed
  follow the preview's three, three at most, and in "Show all" form an Archived
  group with its own paging.
- An archived session or message hit opens through `openSessionLink`, which
  selects the session and leaves it archived.
- The find-in-files palette (`FileContentSearchPalette`, `mod+k f`) is its own
  overlay and does not open the Files tab. It searches the current session's
  effective directory and opens a hit at its line in the context panel. Its own
  input-row toggles add hidden files, gitignored files and regular-expression
  matching; those choices start off and do not follow the Files tree's settings.
  While a query is being typed or searched, the leading magnifier turns into a
  spinner and the previous hits stay in the list, so typing never blanks it and
  no separate searching row appears. Hits are bound to the directory they came
  from: switching session or project drops them at once, and a hit whose open
  check finishes after the switch does not open.
- Icon actions over a document (the Files editor, a plan, a page, image or diagram in the chat, diff headers) use `ToolbarButton` from `action-toolbar.tsx`: 24px, a 14px icon, colour-only hover, the selection fill while a toggle is on, faded while disabled. A toggle keeps one icon and one label naming the option; the fill says whether it is on.
- `ActionToolbar` takes the actions a document has, which depend on what the document is and never on its mode, so a mode switch moves no button. Its groups sit apart by space; with `fold`, unpinned actions move into "More actions" from the end of the row while it does not fit, after `start` gave up its width.
- `NumberInput` keeps the digits typed so far while it is focused, even when the committed value comes back clamped: with a minimum of 50, "1" on the way to "120" would otherwise turn into "50".
- `Textarea` offers emoji on `:` (`components/emoji/`, placed by `components/inline-picker/`); its forwarded ref is the textarea element itself.
- A bottom sheet's list is built from `MobileSheetList`: `MobileSheetRow` for every option and action, `MobileSheetSection` for its captions, and `MobileSheetSearch` in `MobileOverlayPanel`'s `subheader`, so the field stays put while the list scrolls. Every row of a choice passes `selected`, chosen or not, which keeps the check's place; `destructive="confirm"` fills the row red for a tap that cannot be undone. The chosen row takes the selection fill and a check. The model sheet draws its own rows to the same measures, because its list is virtual.
- A dialog renders into the element `OverlayContainerContext` (`overlay-container.ts`) gives it; without one it follows Base UI's default, the portal it is nested in or `document.body`. Tooltips, menus and dialogs opened inside such a dialog follow it through that default. A screen stacked above the body's portals (the server unavailable screen) provides its overlay layer, so what it opens is drawn over it.
- On a phone `DialogContent` is a bottom sheet: `mobile.css` shapes every dialog through `data-slot`, so callers keep one markup for desktop and phone, and the layer's keyboard rider follows the whole keyboard. Tablet layouts and a dialog with `items-start` on its layer keep their centred window.
- A dialog that covers the whole window passes `fullWindow`, which leaves out `pwa-dialog-content` and `oc-window-corners` (an unlayered radius that beats a caller's `rounded-none`). In an installed app window 768 px wide or narrower, `mobile.css` gives that class a max height and padding outside any cascade layer, so it beats the caller's Tailwind classes and would shrink the dialog off the window's edges.
- Every scroller a user sees draws the app's overlay scrollbar, never the native one: `ScrollableOverlay` for a scroller the caller renders, `AttachedOverlayScrollbar` for one a library creates (CodeMirror's `.cm-scroller`), `PopupOverlayScrollbar` for a popup that scrolls itself (`DialogContent`, `DropdownMenuContent`, `ContextMenuContent`, `Textarea`). A new `overflow-auto` element goes through one of them. Only fallback screens after a crash keep the native bar, so they depend on nothing that may have failed.
- A scroller whose content is replaced in place passes `memoryKey` (the list's identity) and `memoryReady` (false while what it shows is not yet that key's content) to `ScrollableOverlay`, and the offset comes back before paint. Omit both and the scroller keeps no memory.
- `OverlayScrollbar` draws a thumb only on an axis whose computed overflow is `auto` or `scroll`: a scroller its owner switched to `hidden`, or a menu left at `visible`, overflows without scrolling and shows none. `dropdownMenuPopupClass` caps a popup at `--available-height` (a caller's own `max-h-*` replaces the cap, so a menu with its own limit writes `max-h-[min(20rem,var(--available-height))]`, or it grows past the safe area on a short screen) and leaves overflow visible, which paints the items past the cap outside the box where the screen edge cuts them off. A popup that is a menu (`DropdownMenuContent`, `DropdownMenuSubContent`, `ContextMenuContent`, `ContextMenuSubContent`) adds `dropdownMenuScrollClass` and a `PopupOverlayScrollbar`, so a menu taller than a short or landscape screen scrolls; the same class caps the menu width at the viewport minus 10 px and both horizontal safe-area insets, the widest a menu fits inside `MenuPositioner`'s collision padding, so a menu that fits keeps its width and a longer label truncates instead of pushing the scrollbar off a narrow screen (a caller's own `max-w-*` replaces the cap, because `cn` merges with tailwind-merge). A popover that reuses `dropdownMenuPopupClass` does not add it: one can host a dropdown portalled into itself (the walkthrough options), and a scrolling popover clips that dropdown. A menu's `PopupOverlayScrollbar` renders inside its `Positioner`, beside the popup: Base UI dismisses a menu on a press outside the positioner, so a thumb rendered anywhere else closes the menu as soon as it is dragged. A mouse press on any overlay thumb leaves focus where it was, as on a native scrollbar, so a menu keeps keyboard navigation after a drag. A menu popup that takes a caller `ref` attaches it with `usePopupScrollerRef` (`popup-scroller-ref.ts`), which hands the scrollbar and the caller the same node in the same commit.
- A one-line label that truncates on a line tighter than its font (a tab label at `leading-[1.2]`, a sidebar row's `leading-tight` description, a Settings field label) uses `oc-truncate` (`index.css`), so fonts taller than the line, such as Noto Sans SC or Segoe UI, keep the tails of g, p and y. The label keeps the size and place plain `truncate` gives it.
- Tab strips keep their scrollbar hidden. `SortableTabsStrip` maps vertical mouse wheels to horizontal scrolling only when `scrollWithWheel` is enabled and the layout is scrollable. Scrolling never selects a tab. Horizontal gestures, Shift+wheel and Ctrl/Cmd+wheel keep their native behavior. The shared `tab-strip-wheel.ts` handler also serves the header session tabs.
- `AttachedOverlayScrollbar` needs a positioned ancestor sharing the library-owned scroller's top and right edges. Its track inset stays identical in rendering and drag calculations, and thumb drags notify the owner because the sibling thumb bypasses the scroller's gesture listeners.
- Scrollbar bindings follow the current container node on every commit because virtualized timelines replace that node on session switches. Prop changes update the existing binding; mounting and unmounting own browser resources.
- Scrollbar visibility remains separate from positioning. Suppressed programmatic motion does no DOM work, and revealing a thumb refreshes overflow and position; hover visibility spans both the scroller and its sibling thumb so the hide timer cannot fire between their pointer events.
- `useScrollShadow` tolerates fractional end offsets, avoids observing the attributes it writes, and clears those attributes when a retained scroller stops owning the shared fade. Opaque scrollers use sibling fade bands inside a positioned frame, with the same surface colour.
- `ActionToolbar` callers keep the status slot's width stable and report menu openings to focus owners. Button recognition attributes also reach folded menu items; `onMenuSelect` handles actions whose transient completion check would disappear with the menu.
- Checkbox, radio and switch fill follows React props from the first paint. Selected, they fill with the theme's text colour and carry a mark in canvas ink, so a choice stays neutral; an unselected box keeps a real outline during hover.
- `destructive` is red text that opens or offers a dangerous action; `destructive-confirm` is the solid red step that cannot be undone. `ghost`, `destructive` and `link` never take a hover fill, so a list row built from a ghost button adds its own.
- `control-states.css` holds the controls' computed colours, keyboard outline and forced colours. It names no cascade layer: it can load before `index.css`, and declaring a layer first would sort it below Tailwind's reset. Solid controls read their ink from `--oc-text-backdrop` first, because transparent themes blank `--surface-background`. The ink on solid red is computed as black or white from the red's luminance, since a custom theme's own error ink may not be readable on it.
- Dropdown trigger callers add layout classes only. Shared trigger geometry and interaction colours come from `dropdownTriggerVariants`: a faint fill mixed from the text colour, with no edge or shadow, so it reads on any surface. Bare value triggers use `INLINE_DROPDOWN_TRIGGER_CLASS`, which brightens the muted parts and never fills.
- In menus, selects and palettes the fill means the highlighted row, for pointer and keyboard alike; a chosen value shows only the check at its end. cmdk calls its highlight `selected`, so `CommandItem` paints that state with the hover fill.
- The two palettes are dialogs with a glass window (`command.styles.ts`); other dialogs stay opaque. The palette's `revert-layer` drops the dialog's background utility and leaves the fill to `oc-glass-popover`, its reduced-transparency fallback included; the scrim and shadow stay the dialog's.
- `ButtonFeedback` keeps the original label in the layout and the accessibility tree while a spinner or check covers it. The caller owns disabling, announcing the outcome and how long the confirmation lasts. Where the wording itself changes, `StableLabel` sizes the control to its widest wording, so neighbours stay in place.
- A `Banner` is a message inside a page: the tint and the icon carry the status, and the text stays neutral.
- The confirm dialog emphasizes `object` only when the name occurs once in the message, because a short name can also be a word of the translated sentence.
- Toast containers leave the tab order, which Sonner gives each of them; the buttons inside stay reachable. Sonner's stylesheet is unlayered and colours the close button itself in the dark theme, so those colours are forced. In the corner layout the close button is out of the flow, so a long message can wrap its buttons onto their own row.
- Exact Ctrl+N/P remain dropdown navigation commands during composition; other composing keys pass through. Physical key codes preserve those commands on non-Latin layouts.
- Dates use local ISO dates, and a date picker that becomes disabled closes its calendar so an answer from another device cannot change a frozen field. Mobile sheet search stays above the list and avoids autofocus so the keyboard does not cover the choices.
- CodeMirror read-only mode disables both direct editing and state-changing commands. Widget containers belong to the editor instance and survive viewport disposal; detached edits map the remembered scroll snapshot through document changes.
- KeepAlive gives every entry an overlay container in `document.body` (`useOverlayContainer`, `OverlayContainerContext`) that is hidden with the entry and removed with it. A dialog or full-window preview inside a retained entry portals into that container (`DialogContent`, `OverlayPortal`), never straight into `document.body`.
- KeepAlive hides a null key without creating a cache entry. Cache updates stay in component state so an abandoned concurrent render cannot evict committed entries or replace their stored JSX; recency promotion preserves DOM order because moving an iframe can reload it. With `retention` the owner decides how long an entry stays and how it is hidden: the component wraps the entry and gets the retained keys, the active one and how many newer entries there are.
- Code, JSON and file paths stay left-to-right in every locale. JSON chevrons follow the tree's local direction; an HTML-level RTL rotation would point them upward. Palette paths retain direction marks so leading dots and trailing slashes survive start truncation.
- Context usage after compaction is unknown until a response reports tokens. Displayed percentages remain unrounded to agree with work status, while colour thresholds use the store's rounded value.
- Heap snapshots stay on the OpenCode machine and are never uploaded because they can contain API keys, prompts and file contents.
- Live status text shimmers through `ShimmerText` in React and `createShimmerSlot` in native rows (`shimmer.ts`), only while animated running indicators are enabled. A node shimmers while its slot holds it and stops when the text settles, unmounts or sits under a paused clock. A transcript hidden by `KeepAlive`, a whole chat that is off screen and the composer status row under `opacity-0` all count as paused. `ShimmerText` takes `still` for text that waits on the reader, such as a permission prompt.

## Decisions

### Why wheel scrolling checks the DOM target

React wheel events from a tab's portalled context menu bubble through the strip even while the pointer is over the popup. The shared wheel handler checks DOM containment so scrolling the menu leaves the tabs behind it unchanged.

### Why a tight truncated label pads and pulls back, and not a looser line or a one-axis clip

`truncate` clips at the padding edge, so `oc-truncate` adds 0.25em of padding above and below and takes it back with a negative margin: the clip grows, the layout does not. A looser line height (`leading-normal`) also shows the tails, but it is the font's own height, so it moves two-line rows by a pixel or two in every font. Clipping only sideways (`overflow-x: clip`, as the draft heading does) leaves a flex item without its zero minimum width, so a label in a row stops shrinking and never gets its ellipsis.

### Which tooltip a control takes

`Tooltip` is the base, for anything that is not a plain button, such as a whole row or a label. `ButtonTooltip` (`action-toolbar.tsx`) is one button that sits alone, disabled or not: its span takes the hover a disabled button refuses, and a menu trigger goes inside it. `HoverTooltip` (`row-tooltip.tsx`) is a button repeated in a list that mounts and unmounts rows, such as the transcript: it mounts a root only while hovered, adds no DOM, and needs no provider. `DeferredTooltip` (`row-tooltip.tsx`) is the action buttons of a list row that must keep `Tooltip`'s full behaviour: the provider's delay and group, hover into the label, long press on touch. `DelegatedTooltip` (`row-tooltip.tsx`) is the buttons of a list that keeps its rows mounted: controls carry `data-row-tooltip`, and one tooltip listens on the list. A `Tooltip` per row in either list would keep thousands of roots for a label that shows at most once.

`TooltipContent` sits above every dialog and menu layer (the picture viewer is at 70, its popover at 120): a tooltip below the surface its button is on never shows.

The first label waits 400 ms, the default of `TooltipProvider`; right after one was open, a neighbour's opens at once. `Tooltip`'s `delayDuration` goes to its trigger and not to a provider of its own, which would cut the tooltip off from that group. `HoverTooltip` and `DelegatedTooltip` run the same delay and one shared group of their own (`useRowTooltip.ts`), because a tooltip with no trigger never reads the provider.

### Why a deferred tooltip links a real trigger to a button already on screen

A closed `Tooltip` with its trigger runs about 134 hooks, and a sidebar row has several. `DeferredTooltip` runs two until the pointer or focus first reaches its button, then mounts an ordinary `Tooltip` beside it. The button cannot become the trigger's child at that point: React would replace its DOM node under the pointer and drop its focus. So the trigger renders nothing, registers the existing button as its element, and the button passes its events on; the trigger's `data-` attributes (`data-popup-open` keeps a row's actions shown) go onto the button. It mounts with `flushSync` in the capture phase, so the trigger sees the same event that mounted it. Delays, grouping, pen, hover into the label and long press are then `Tooltip`'s own, which a separate state machine such as `HoverTooltip`'s only approximates. An event `Tooltip` starts to listen for goes into `LINKED_EVENTS`.

### A menu in every row of a list

`DropdownMenu deferred` is the menu of a row in a list that mounts and unmounts rows, such as the sidebar. A closed Base UI menu root runs about 200 hooks, a sixth of a sidebar session row, and a list mounts a screenful of rows at every scroll step. So the trigger binds to the menu by handle, which works with no root, and `DropdownMenuContent` mounts the root around itself once the pointer, focus or a press reaches the trigger, which is before Base UI opens on mousedown or a key. A tap brings the pointer and its press in one task, so a press mounts the root at once, in the capture phase: Base UI records how the menu opened (where focus returns, the touch scroll lock) as the press bubbles. A click that nothing came before, such as a screen reader's, mounts the root and opens it through the handle. Until the root mounts, the trigger states `aria-expanded=false` itself, which Base UI does only from the root. A menu opened through `open` keeps its root from then on, so its close still animates and reports `onOpenChangeComplete`. Base UI 1.9 gives a context menu no handle, so a row's `ContextMenu` still mounts its own root.

### Why a KeepAlive entry owns an overlay container, and its dialogs are not closed on hide

React hides a hidden Activity's own DOM and disconnects its effects, but what the
entry portalled into `document.body` stays on screen. A dialog left open there
covered the next session with Escape, outside press and its close button dead:
Base UI applies a close from an effect, and a hidden tree runs none (issue 8370).
Hiding the entry's container in the same commit treats the portal like the rest
of the entry: gone while hidden, back as it was when the entry returns, an
iframe inside it not reloaded. Closing the dialog on hide instead cannot finish
while the tree is hidden, so it would need each owner to unmount its dialog and
would lose what the user typed in a page opened full screen.

### Why KeepAlive snapshots before hiding

`onBeforeHide` runs for the outgoing non-null key in React's before-mutation
snapshot phase. Consumers can capture measurable DOM before Activity or a
placeholder host hides it. Layout-effect cleanup can already see hidden nodes,
so it cannot provide the same capture guarantee. Same-key updates do not capture.

### Why the toolbar folds by trying, not by arithmetic

`ActionToolbar` hides actions from the end of the row through a `data-folded` attribute set on the DOM until the row stops overflowing, then renders the menu from what it hid. Counting fixed 24px slots, as the Files toolbar did before, breaks on anything that is not a button: the save status, the inline go-to-line field, labels in other languages. React never renders `data-folded`, so a render keeps the fit until the next one runs on a resize or a changed set of actions.

### Why hover dismissal follows the opening reason

A menu opened through the controlled `open` prop must not close because the pointer left it: filtering can shrink it away from a stationary pointer while the user types. Base UI 1.9 no longer treats such a menu as hover-dismissible on its own, but two paths still close it: a programmatically opened menu with `openOnHover` reports `trigger-hover` when the pointer leaves the trigger, and a menu opened by hover, closed and reopened through `open` still closes when the pointer leaves the popup. The shared dropdown root cancels that hover close unless a trigger-hover event opened the menu, preserving explicit hover menus without caller-specific workarounds.

### Why replacing a row menu skips its exit animation

The mobile sidebar and the mobile Files list group their row context menus so a new row can take over even while Base UI is still ignoring outside presses from the previous long press. A replacement removes the old popup immediately; letting it play its exit animation would still put two menus on screen. Ordinary dismissal keeps the animation. The popup's ref releases its own open state once the DOM node is gone, so a removed row cannot keep its menu open, and ref cleanup followed by immediate reattachment does not cancel the menu.

### Why Base UI stays at 1.7 or later

Base UI unmounts a closing popup once its exit transition finishes. Before 1.7, a transition cancelled midway (`data-instant` switches transitions off, a style change interrupts it) with no new one started left the wait pending forever: the popup stayed in the DOM with `data-ending-style`, and its `GlassRedrawGuard` kept the viewport-wide blurred layer under the page. In the installed app on 1.4 tooltips got stuck this way within half an hour of normal use, and one stuck tooltip held about 230 MB in the GPU process, because every layer above the blur was composited on its own. A guard that ignored closed popups would still leave the stuck popup and its subscriptions mounted, so the fix is the library version, which covers every popup kind at once.

### Why archived results are a separate group and not a setting

Archived sessions and their messages are always part of the palette's search.
Sessions get an Archived group of their own under the active ones, and a
message hit from one carries an "Archived" tag. A synced setting
"Show archived sessions in command palette", off by default, did this before:
a search that found nothing gave no hint that the answer sat in the archive,
and the setting brought typed flags, a Filters menu and a status line to
explain why results were missing. A separate, short group keeps archived rows
from crowding active ones without anything to configure.

### Why archived message hits get a request of their own

Hits come newest first, and archived conversations are usually the oldest: in
one list they sat pages below every active hit, and the preview of three never
showed one. The first request still asks for every lifecycle, so hits of
unknown lifecycle stay listed; the archived request only adds what that list
has not reached, and an archived hit the list reaches later is shown there
once. A server that ignores the lifecycle parameter answers the archived
request with unmarked hits, and the palette then drops that answer whole.

### Why a message hit of unknown lifecycle is shown as active

A server older than the lifecycle fields sends hits without `archived` and
ignores the lifecycle parameter. The palette asks for everything, so nothing
has to be hidden: the session caches mark the hits they know, and the rest
are listed without the tag. Hiding them, as an active-only request once
required, would drop every hit from a session the caches have not loaded.

### Why a scrolling popup gets a sibling frame and not a wrapper

A dialog window and a menu are their own scroll containers: Base UI renders the popup, and callers size, pad and lay it out through its `className`. A thumb placed inside it would scroll away with the content, and wrapping the content in `ScrollableOverlay` would move every caller's padding, gap and overflow classes onto a new element. `PopupOverlayScrollbar` instead renders next to the popup in the same positioned parent and keeps a frame on the popup's `offsetTop/Left/Width/Height`. Offsets ignore the open and close scale, so the frame lands where the popup comes to rest; client rects read during the opening animation were 2% small.

### Why the height morph watches content and leaves the position to Base UI

The popup's height follows a `MutationObserver` on its content, not a `ResizeObserver` on the box: the animation itself resizes the box every frame, and a flex child such as the model list shrinks with it, so a size observer would restart the move on every frame. The hook also does not hold the anchored edge itself. Base UI's positioner re-places the popup from its animated height before paint in the same frame, so the edge facing the trigger stays put; a per-frame offset tried first doubled that correction and threw the edge up to 60px off.

### Why loading indicators keep a shared clock and fixed geometry

Spinners step on the shared clock at 4 frames per second. Busy dots keep their width and always show at least 1 dot so labels stay still and activity does not appear stopped. Spinner bars are paths because `index.css` forces `fill: none` on rectangles and circles inside buttons and `role="button"` rows.

### Why progress glyphs are SVG parts animated by CSS, and not animated images or a native layer

Each glyph (`progress-glyph.tsx`) is the app's own icon with its moving part drawn separately, animated from `index.css` with `transform` and `opacity` keyframes only. The compositor draws that motion with no style, layout or paint per frame, and every glyph on screen shares the same frames, so ten cost about one point of CPU more than one. A part that moves with `transform` is an HTML layer over the icon that holds its own svg of the same 24 units, and its origin and offsets are percentages of the icon. Chromium keeps a transform animation on an SVG element off the compositor at any device scale or page zoom other than 1, such as a 130 percent display, and then recalculates style and lays out the page on every frame. At a device scale of 1.3, SVG parts cost 60 style recalculations a second and up to 60 layouts, and HTML layers cost none. `scripts/perf/DOCUMENTATION.md` lists the fixture variants that show it. Parts that animate `opacity` are not affected and stay in the still svg. Animated PNG masks, a shared canvas that redrew them together, and a macOS Core Animation layer over the window were tried first. Measured without a window on an Apple M5, the PNG masks cost the same as the CSS glyphs, 3 to 7 points of one core for any continuous motion (`scripts/perf/DOCUMENTATION.md`, profile:animation); the canvas only cut the extra frames of masks that played out of step, and the native layer moved its 12 to 16 points into WindowServer. A paused clock keeps the glyph on its first frame through `data-paused`. The moving part is cut out of the sprite path (`progressGlyphArt.ts`) so it is never drawn twice; the glyph test fails when a sprite update moves it. The workflow nodes light a quarter of the 2.4 s cycle apart through negative animation delays. Every part is a path: `index.css` clears the fill of circles and rects inside buttons and `role="button"` rows, where tabs and sidebar rows put these glyphs.

### Why the shimmer uses an animated mask

The browser plays the sweep mask itself (`node scripts/activity-masks.mjs` regenerates it), so no script writes per frame. The sweep crosses the text every 2.5 seconds, mirrors in RTL and gives way to plain text in forced colors. The composited alternatives cost as much or more: a soft-edged window sliding over a bright copy of the text spends 9 to 11 points in the GPU process, and a hard-edged one needs a copy of the label's children, which native rows rewrite.

The marker is `data-oc-shimmer` because React and native rows rewrite `className`. Each slot holds one label. A callback ref releases it on pause or unmount. A hidden transcript runs no layout effects, so `useTranscriptList` suspends the native renderer when the list disconnects. Built rows release their slots and register again when shown. The composer status row follows the scroll state through `PauseClock` because it stays mounted under `opacity-0` while the reader scrolls away.

### Why startup overlays mount with the real shell

Authentication and connection loaders hand off without fading; the mobile shell fades the startup overlay through `ready`, while desktop unmounts it as soon as the interface is available. Each restart gets its own slow-start delay, and the hint stays through the fade below the centred logo so the logo never shifts; config updates use only the animated logo because their internal status text adds jargon.

### Why About reserves version rows before lookup finishes

Both version rows occupy space from the first frame so asynchronous lookups leave the dialog height unchanged. An undefined version means loading and null means a completed lookup without a version; server failure can fall back to the native shell version.

### Why the logo shares generated geometry with startup splashes

`scripts/brand/generate.mjs` derives `openChamberLogoArt.ts` from `scripts/brand/geometry.mjs` and also writes the pre-React splashes, keeping the handoff's pose identical. Levitation starts and ends in that pose, uses the logo's isometric projection and a larger canvas for lifted plates, and startup variants keep the pre-paint palette while the theme hydrates.

### Why celebrations keep their own colours and deterministic spread

Holiday ornaments depict real objects whose colours stay constant across themes, and small white details need an outline to remain visible on light backgrounds. Particle spread stays deterministic across renders; detailed ornaments get more room than hearts and flowers, and the overlay lifetime covers the final volley and the longer ghost drift.

### Why layout animation defers toolbar and shadow measurements

A side column resizes these controls on every animation frame. Toolbar fitting and scroll-shadow layout reads wait for the animation to settle so they do not force repeated page layouts; scrolling still updates shadows immediately.

### Why the palette resets on opening and keeps search results stationary

Resetting on opening leaves content visible throughout the closing animation. A fixed-height, top-anchored palette keeps the input stationary as results and the Back row change, and idle git loading avoids flooding the first render and file search with store updates.

### Why palette searches distinguish names, metadata and hidden content

Commands, Settings pages and projects match word starts, and English Settings titles stay searchable alongside translations; file names rank first but the full relative path remains searchable. Name matches precede message content, archived sessions match titles only to avoid filling a project match with its entire archive, and highlights use the exact matcher input's offsets so metadata-only matches leave titles plain.

### Why palette file search excludes nested worktree copies

Nested worktrees hold duplicate project files that usually lead to the wrong copy. Filtering them consumes result slots, so the request limit increases when exclusions exist; without a query, already-open files come first because switching between them is the common use.

### Why path input in the command palette reuses the @ path resolver

Typing `/`, `~/`, `./` or `../` into the palette is a different scope from the project index, not a second palette: it lists one directory with the same resolver and current-level ranking as the composer's `@` path list, then opens a file by the same check the palette already uses. Sharing the resolver keeps the path forms, Windows drives and relative resolution identical in both places, and a separate opener panel would duplicate the palette's input, keyboard and open code while adding a second shortcut to learn.

### Why find in files owns its scope instead of following the Files tree

Those toggles describe what the user wants to browse, and a repository showing hidden and ignored folders can hold gigabytes of build output and dependency trees. The palette starts from tracked, non-hidden files and offers its own hidden and ignored toggles, so a search from any surface does not inherit a multi-gigabyte scan unless the user asks for it. Browsing those folders stays in the Files tab, where the same toggles already control its own search.

### Why message search avoids unsupported empty claims

Reasoning hits appear only when reasoning is both indexed and visible, so every hit leads to visible content. Disabled message search stays silent, and loading or unavailable search cannot justify a global "No results" claim; reply and reasoning hits keep distinct row identities even when they belong to one message.

### Why confirmation uses the app dialog and always settles

Native confirmation can leave Electron text input unfocusable on Windows and does not open in a webview. Dismissal, owner unmount and replacement by another question resolve the pending answer as false so no caller waits for an answer that cannot arrive.

### Why popup placement and dismissal stay explicit

Searchable popups choose their side once before paint and hold it until close so filtering cannot move the input; upward popups put search next to the trigger. Window blur closes menus, and an open menu disables the desktop title bar's drag region so title-bar clicks reach dismissal; Shift+F10 explicitly opens context menus on browsers that lack that translation and cancels the original key event to avoid duplicate opening.

### Why popup integration preserves the parent's layout and focus

Command content lets its parent paint the background so inset shadows remain visible, and select portals use `display: contents` so dialog flex gaps do not gain another row. Native safe-area insets participate in select and menu collision sizing and update while the popup is open; merged dropdown refs preserve React 19 cleanup callbacks, and dialog initial focus preserves an already-focused control before choosing a text field or the window.

### Why menus take their collision padding from MenuPositioner and not from each content component

`MenuPositioner` wraps Base UI's `Menu.Positioner` and adds the `--oc-safe-area-*` insets to Base UI's 5 px collision padding through `useSafeAreaCollisionPadding`, the hook select uses with its own 8 px margin. `DropdownMenuContent`, `ContextMenuContent`, both submenu contents and a feature's own menu popup render it, because a bare Base UI `Positioner` ignores the inset. An edge-to-edge phone WebView, Android 15 and later, lets the viewport run under the navigation bar, and a menu measured against the viewport alone grows into the bar and hides its last items. A runtime with no inset keeps Base UI's own padding, so desktop, web and VS Code place menus as before. The positioner mounts only while a menu is open, so the observers on the document root exist only then. The measuring sits in `hooks/` because components may not hold effects. Popovers and tooltips keep their own paddings.

### Why glass and nested dialogs dim as whole layers

Open glass popups temporarily enable the full-viewport blur guard to prevent Chromium stale-blur redraws, and closed popups pay no cost for that layer. Nested dialogs dim the whole parent popup through brightness, including scrolled content, and dialogs opened from docked panels clear the panel's surface context because they float over the app.

### Why mobile overlays separate keyboard travel from entrance

During entrance the keyboard anchor snaps and only the panel rise animates; following a simultaneously closing keyboard makes the entrance jerky. After entrance, compositor translation follows the keyboard curve from the current position because animating `bottom` forces stepped main-thread layouts; centred dialogs ride half the keyboard travel, phone sheets ride all of it, and top-held windows stay still.

### Why mobile overlays close within the gesture and newest layer

The close notification runs in layout-effect cleanup during the closing click so iOS still permits keyboard-restoring focus within that gesture. Each panel keeps a stable back-stack identity calling its latest closer, Escape and Android Back target the newest layer, and sheets centre over the chat column while the scrim covers the whole app; virtual lists own their scrolling and other sheets contain overscroll so the page behind them does not bounce.

### Why CodeMirror detaches hidden DOM and snapshots before hiding

Hiding the editor in place costs Chrome accessibility clients a 200 to 300 ms frame, while removing its DOM costs a few ms. Scroll events capture snapshots before detached or hidden scrollers report zero offsets, and a layout effect removes the DOM in the same commit that hides its host so the browser never lays it out hidden in place.

### Why editor measurements and reconfiguration stay selective

CodeMirror's measurement phase reads gutter and visible widths for unwrapped widgets and keeps the last real sizes while hidden; measuring on each update forces layout on each keystroke. Only changed inputs reconfigure compartments because reconfiguration rebuilds gutters and measures again; the scrollbar frame excludes bottom panels, and widget field focus is tracked through both focus and pointer events so redraws restore the active field without reviving focus after an unfocusable press.

### Why overlay scrollbars cache geometry and own their dynamic DOM

React owns stable thumb elements while the binding owns their attributes and styles, avoiding React renders during scrolling. Cached conversions keep the scroll path to offset reads and transform writes. Visible thumbs coalesce resize and scroll updates into one read-before-write pass on the next frame. Hidden thumbs defer measurement until shown. Writes skip unchanged values because `:has()` gutter styles invalidate even on redundant hidden writes.

### Why the thumb moves from script and not on a scroll timeline

A `transform` written from script makes Chromium re-layerize the page on every frame of a scroll (`PaintArtifactCompositor::Update` 51 times a second against 7 with the thumb still, about 0.9 ms each, scrolling a 100-turn chat). Driving the vertical thumb with a `ScrollTimeline` animation removes those passes from the main thread, and was tried: headed, on a real GPU, the main thread saved 7 to 18 ms/s while the GPU process and its compositor thread spent 10 to 15 ms/s more, and over ten alternating pairs the GPU process read 23% higher with total CPU unchanged and more frames over 20 ms. The script-driven thumb stays.

The script writes the thumb's position only when it lands on another device pixel (`toDevicePixel`, compared with the last position written as a number, since the browser reads a transform back in its own serialization). A thumb's travel is the track length over the scroll range, a fraction of a pixel per scrolled pixel in a long chat, so most scroll frames find the thumb where it was and leave style, prepaint and layerize alone. Dragging and the geometry the drag uses are unchanged.

### Why scroll shadows have a hook outside their wrapper

The side conversation (`BtwPanel`) owns its scroll element. The shared hook keeps its fades consistent with the `ScrollShadow` wrapper.

### Why provider masks use decoded bytes

Uploaded and extension logos keep their own colours. Monochrome logos can follow text colour through a mask, which provides no image failure signal. A bundled mask pairs with a hidden image so an unreadable asset can fall through. Remote masks receive already decoded bytes from the shared URL cache. While a cold logo loads or retries, the row shows its own fallback. The working chip leaves the mark empty and the status label announces only the work.

### Why number inputs keep the latest committed value

Back-to-back steps can arrive before the parent renders the new value, so the committed-value ref is the next step's source. Controlled parents must accept those commits without rejection or debounce because the ref can otherwise lead the prop; touch handling swallows the follow-up click even after layout shifts, and the control matches the mobile button height floor to avoid clipping.

The phone layout has no input to carry the caller's `aria-label`, so it names the group and both buttons add that name to their own ("Decrease value" + the setting). Without it a screen reader reads every stepper on a page the same.

### Why prose fields are their own components and not the default

`Input` and `Textarea` turn autocorrect, automatic capitals and spell check off, because many of their callers take commands, paths, names, URLs and code. Text a person writes in sentences (a note, an answer, a comment, a goal, a prompt, a description) is corrected by the phone's keyboard, as in the composer: `ProseInput` and `ProseTextarea` (`prose-field.tsx`) are the same components with autocorrect and automatic capitals on while the UI store says `isMobile`. A field built on CodeMirror takes the same from `proseEditing` (`lib/codemirror/proseEditing.ts`), and one built on `ComposerEditor` passes `autoCorrect` and `autoCapitalize`. Turning them on in the shared components was the alternative; it would rewrite a command or a server name as it is typed. Prompts count as prose although they can mention a command or hold a placeholder, since most of what they hold is sentences and a model reads them. A command template (Settings → Commands) does not: OpenCode runs its `` !`cmd` `` parts in a shell, so a corrected word changes what runs. iOS turned `npm run tsc` into `npm run tax` there. Its field is a plain `Textarea`; the command's description is prose.

None of the three touches spell check, so it stays off in `ProseInput`, `ProseTextarea`, plans and skills. iOS ties smart punctuation to it: with `spellcheck="true"` it types `--flag` as `—flag` and straight quotes as curly ones, which breaks a command in a prompt or a skill's header without a visible error. Autocorrect works without it. Notes and comments keep the spell check they set for themselves.

A workflow argument of type `string` is not prose: it is as often a branch, a path or a URL, and a capital letter there changes the value. Only its multi-line `text` type is.

`useDeviceInfo` was the other way to tell a phone. Reading it also sets the device classes on the document root, which would restyle a page shared with other people (`share-document`), while that page already has a stand-in for the store.

### Why textareas measure their full minimum height

The resize floor includes the rendered textarea minimum, caller overrides, footer row, gap and padding, and also clamps stored heights because a full-height inner column prevents CSS alone from enforcing that floor.

### Why tab geometry avoids scaling and unwanted motion

Dragging applies translation only so tabs retain their width over differently sized neighbours; touch requires a long press so swipes still scroll, and RTL uses rectangle sorting because later tabs lie to the left. Indicator placement uses offsets unaffected by popup scale, first measurement and membership changes snap, real tab switches animate with a duration matching `.pill-tabs__indicator--is-animated`, and a non-composited indicator avoids WKWebView flicker inside a transforming ancestor.

### Why tab sizing preserves labels and clears fades

Content-sized parents need intrinsic strip width because a container query cannot derive usable width from a parent that depends on its children. Scrolling strips do not shrink their tabs, folder-qualified labels remain uncapped, and active tabs clear edge fades where possible; oversized tabs keep nearest scrolling and the first and last tabs reach the track ends. Close buttons clear inherited native titles so custom tooltips do not appear beside browser titles.

### Why tooltip state stays local and respects dismissal

Repeated-row tooltips keep state in the tooltip leaf so hovering never renders the entire row, and delegated tooltips stay dismissed after a press or scroll until the pointer leaves so they cannot cover a newly opened menu. Dragging and touch do not start hover, grouped tooltip moves skip a second wait and entry animation, and a caller-cancelled state change leaves the tooltip unchanged.

### Why toast observation stays inside the toaster

Observing the whole document would query on every streamed token, so only the toaster section is observed. Style pinning compares serialized values before writing because its observer watches styles and redundant writes can trigger itself; app toast classes use rem and the interface font because Sonner's built-in pixel styling ignores interface sizing, and the countdown ring follows the same duration and hover pause as dismissal. Sonner folds toasts behind the newest one and hides the fourth, so a toast whose action must stay in reach carries `KEEP_TOAST_REACHABLE_CLASS`, and while it is up the toaster keeps every toast spread out. That toast's action has its own fixed deadline, so its ring keeps running under the pointer. Explicit toast type aliases keep declarations from expanding Sonner types it does not export.

### Why animated text uses one CSS sweep

Per-character spans and JavaScript animations consume a quarter of main-thread work in a measured agent run because streaming tool rows mount continually. One CSS sweep runs on mount, and later title updates change text in place without replaying it.

### Why compact controls preserve text and keyboard meaning

The JSON tree keeps a small arrow with an expanded invisible hit area because the mobile button floor would make its row taller than neighbouring rows. Diff counts retain a literal space for copying and screen readers even though flex layout draws the visible gap; Help lists only currently bound actions, and fixed-width seconds with tabular figures keep memory legends from jittering as values change.

### Why update actions follow installation ownership

Web fallback commands apply only to package-manager installations because they cannot update a manually installed copy. Web servers blocked by `manual-install`, `service-manager` or `container` show their manual update guidance in the dialog without an `Update Now` action, matching Settings > About. A container gets steps for its host and no `openchamber update` command, also when only the install route refuses. Linux desktop-host installations request their password on the host's own screen, every Canary build links to the shared `canary` prerelease, and long Canary groups fold so a night with hundreds of commits does not fill the dialog before the reader chooses to expand it.

### Why a hidden row keeps its size and not the 0 it measures

Virtual lists measure rows through `lib/measure-shown-row.ts`. Every row of a hidden list measures 0, so the list mounted more rows to fill the space, measured those as 0 too, and React stopped it with too many updates: a large JSON tree hidden at its end lost its whole view.
