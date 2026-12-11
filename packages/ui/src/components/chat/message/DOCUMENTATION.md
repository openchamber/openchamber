# Chat messages

## Ownership

This module owns message bodies, transcript notices, selection menus, quote
highlights, attachment previews and message exports. `body/` composes message
actions and renderers. [Message parts](parts/DOCUMENTATION.md) owns individual
part rendering and tool rows; the neighbouring timeline owns virtualization,
turn projection and scroll-follow policy.

## Invariants

- A dispatched session's transcript row shows the status its child reported, which describes where the work stands; if the child made no report, the row shows how the turn ended.
- Quote highlights use the CSS Custom Highlight API without modifying rendered
  Markdown. Each column publishes and removes only its own marks; named browser
  highlights merge all owners because several columns can share a document.
- The highlight layer owns hover, popover and scroll-follow state so highlight
  activity does not re-render the chat column. Streaming mutation observation
  covers marked messages and row mounting, avoiding unrelated live text.
- Revealing a quote uses the timeline controller to release live follow and
  mount virtualized rows. Page frames and lazy Markdown can appear later, so
  resolution waits for them. Long answers advance through their mounted slices
  after releasing the first-row navigation hold to avoid competing scrolls.
- Desktop mark popovers wait for a resting pointer and remain open across the
  corridor between mark and popover. Position checks cross portals reliably.
  Touch taps ending a selection leave it to the selection menu. Page marks use
  click reports because the host cannot observe the pointer inside a frame.
- A page can be inline and full screen at once. The most recently registered
  frame answers reveals, and a page opens only popovers for its own marks.
  Full-screen menus and popovers portal inside the modal to escape its inert
  outside content.
- Only one page selection is active. Dropping the tracked selection clears its
  frame highlight without echoing another selection report. A column removing
  its marks leaves every other column's marks intact.
- A selection spanning long-answer rows belongs to the row where it starts.
  Quote anchors count the entire message text across slices. Page anchors count
  the page's own text and retain the source message and render-part identity.
- Captured quotes survive native selection collapse while a comment input or
  its voice overlay owns focus. Mobile composer comment mode keeps the quote
  until attach, cancel or a scope change; changing sessions or starting a new
  draft closes the menu even when no selection event fires.
- An open desktop comment on message text follows its message when the timeline
  remounts the body in another row, as when a working step becomes the final
  answer: the leaving menu hands its quote, typed text and pasted images to the
  next menu of the same session and message that can resolve the quote
  (`selectionCommentHandoff.ts`), within two seconds; every leave and take
  drops the drafts past that deadline, so abandoned ones do not pile up. The next menu takes the draft in a
  passive effect, because it renders inside the body whose ref it reads and
  React attaches that ref after the menu's layout effects. A menu hidden with
  its session and shown again does not take back its own draft, so hiding
  still closes the comment.
- A desktop selection comment owns its recording for the lifetime of the
  comment, not of its popover. When the message moves to the row that
  replaces it, the recording, its processing and failed audio move with the
  comment (`selectionCommentDictation.ts`): a transcript that arrives between
  the rows waits for the restored editor and lands there once. Dismissal, a
  hidden session, or a handoff nobody restores discards the audio, because the
  comment has no durable target. The menu tells a moved message from a hidden
  session by its message body: a replaced row's body has left the document, a
  hidden session's has not. The body is read after React attaches its ref,
  since the ref is not set yet in the menu's layout effects and is already
  cleared in their cleanup. Recovery stays in the popover because
  clicking outside dismisses it. An inserted transcript joins the current
  comment before Attach.
- Editing a quote mark's comment dictates into the open edit only. Closing the
  edit, by Save, Escape or a press outside, discards its recording, the same
  as typed text that was never saved; Save waits until the transcript lands.
- A one-row comment field (a new selection comment, a quote mark's edit) gives
  its text the popover's full width once the text wraps, with its buttons on a
  row below (`useStackedCommentField`). It stays that way until the field is
  cleared, because the wider field would fit the text on one line again and
  flip the layout back and forth. Both boxes ease into a new height with the
  shared size morph, and a desktop selection menu placed above its quote holds
  its bottom edge to the quote with CSS `bottom`. Positioning its top from the
  measured height painted one frame of the grown menu hanging down from the
  old spot before it jumped up; `bottom` needs no measurement and keeps whole
  pixels, which `translateY(-100%)` would not.
- Attachment focus belongs to the column's composer before comment images are
  attached. Images from an abandoned comment never enter the composer.
- Hidden user continuations are determined by display normalization, keeping
  neighbouring visible turns continuous. Linked-item display parts preserve
  their context identity and stay client-only; their backing data stays outside
  the ordinary file shape. Provider descriptor changes refresh chip labels.
  File range deduplication compares against code comments when a message has
  them. Hashing every attachment URL, even against an empty set, flattened
  large inline image strings in V8 during session switches.
- A note to a saved copy ("File saved on disk: [name](path)", from
  `savedFileNoteText`) is dropped from display when the same message carries a
  file of that name, so audio, video or an image saved as a copy shows once
  and its citation opens nothing rather than the note. A path note that stands
  in for its file stays. A note is a `text/plain` data URL; a file mentioned by
  path is also `text/plain` until OpenCode reads it, but its URL is `file://`,
  so it counts as the carried file. Only `text/plain` data URLs whose name
  matches a carried file are decoded, so large inline attachments are never
  read.
- Message comparison includes assistant error identity, tool output, synthetic
  shell-action state, pending inbox state and compaction summaries, so
  error-only, delivery-only and streamed changes reach memoized rows.
- A steered prompt (Steer, or Send now from the queue) that OpenCode still
  holds in the inbox (`isWaitingSteer`: `pending` with the client-only `steer`
  mark from the optimistic send or the inbox item's `steer` delivery) hides
  history-only actions (revert, fork, context pin) and the enqueue timestamp
  until delivery, and keeps local actions (copy, save as snippet, selection)
  available. Once the steer has waited past 1.5 seconds, counted
  from the creation time the row first rendered with (`useShownSteerWait`), its
  bubble gets a dashed border and its live region, mounted while the steer is
  pending, says it is waiting; after a reload a long-held steer gets both at
  once. A later echo with a server-stamped time does not move the deadline, so
  clock skew cannot skip or restart the grace period.
  Delivery clears both in the same render. An ordinary Send keeps its usual
  bubble however long the inbox holds it: `pending` alone never changes it.
- Image preview measurements belong to their URL. An effect-based reset can
  race the load event of a cached image and leave the viewer incorrectly sized.
- The image viewer never upscales a picture past its natural size at fit. On
  desktop it opens in a centered lightbox whose column keeps a 240 px minimum
  width so the title, download and close controls stay usable beside a small
  picture, and a click beside a small picture dismisses it while a click in the
  header's bottom padding does not. Double-clicking, Ctrl/⌘ + wheel, a trackpad
  pinch, or a two-finger touch pinch anywhere over the overlay enlarges the
  picture into a full-window pannable canvas with zoom controls, and returning
  to fit restores the lightbox without remounting the image. On phones the
  viewer opens full screen with the shared mobile header bar, full-width fit
  for wide pictures, two-finger pinch anchored under both fingers, double-tap
  between fit and actual size (or 2× when already near actual size), and direct
  one-finger touch panning while zoomed; the canvas uses `touch-action: none`
  with non-passive `touchstart` so mobile browsers (including Firefox Android
  APZ) do not claim a staggered first finger for native scroll and cancel the
  pinch. Gallery arrows hide while zoomed, zoom resets when stepping between
  pictures, and closing keeps the active item and zoom state through the exit
  fade. The desktop backdrop stays mounted (hidden via opacity and
  `pointer-events-none`) while zoomed so a two-finger pinch starting in the side
  margins never loses its touch target mid-gesture. While open, the viewer sets
  the shared `oc-dialog-open` class (`useDialogOpenClass`) and
  `app-region-no-drag` so Electron's titlebar drag strip cannot intercept clicks
  on the zoomed top bar. `usePreviewDismissLayer` handles capture-phase Escape
  and the Android back button, and `useOverlayAutoFocus` pulls focus out of
  sandboxed rendered-page iframes and traps Tab inside the viewer while
  capture-phase arrow keys step the gallery. Both desktop and phone share
  `hooks/useImageZoom.ts` and `views/files/previews/imageZoom.ts` with the Files
  image viewer, with `dir="ltr"` on the scrollable image canvas so pan/zoom
  geometry stays physical in RTL locales while chrome mirrors normally.
  Downloaded filenames only keep an extension matching the blob's image MIME
  type (`imagePreviewSource.ts`).
- A quote popover's shadow belongs to the outer box that hugs its card. Keeping
  it off the backdrop-filter element preserves the card's matching radius.
- Image downloads read an owner-supplied loader or an inline data/object URL.
  The viewer does not fetch arbitrary remote or runtime asset URLs, and VS Code
  offers no download. Export geometry and runtime save contracts are documented
  in [message parts](parts/DOCUMENTATION.md#turn-footer-copy-and-image).
- Inline prompt image tiles and their full-size previews give `StatusImage`
  the image Blob. Each mounted image owns its object URL. The stable part
  identity is used for navigation and gallery selection, never for fetching.

## Decisions

### Why a steer's wait shows after a grace period and on the bubble

Most steers reach the agent at its next step, within a second, so marking every
steer at once flashed a status on nearly every follow-up. The mark waits out
1.5 seconds and then changes the bubble's border to dashed. The
earlier text row under the bubble added a line that came and went, and a border
change moves nothing in the layout.

### Why the waiting outline is an SVG path and not border-style: dashed

A 1px `dashed` border draws dashes a few pixels long, which read as dots, and the
browser fits them to each side separately. `SteerWaitOutline` draws one path
around the bubble with its measured corner radii, the small tail corner
included, and sets `pathLength` to a whole number of dash-and-gap tiles, so the
dashes run continuously around the corners and the pattern closes without a
seam. A CSS mask over a solid border was tried first; it can only stripe each
side on its own.

### Why HTTP Mermaid sources use runtime URL classification

A Mermaid source URL can name the UI origin, the active remote server or an external host. `runtimeFetch` owns that distinction so active-server reads retain authentication even when the UI has another origin; external URLs keep their destination without runtime credentials. Inline data/blob image reads use `fetchBypassingRuntimeBridge`.

### Why the image viewer keeps its column wider than a small picture

The Files preview never upscales, and a 64×64 image blown up to the viewport reads as blurry. Capping the picture alone would collapse the title, download and close row to the picture's width, so `imagePreviewLayout.ts` keeps the column at a 240 px minimum while the picture stays at its natural size and centres in it. Only the header and the picture take pointer events, so a click beside a small picture still reaches the backdrop and closes the viewer. The space between header and picture is the header's bottom padding, not a flex gap, so a click there lands on the header and keeps the viewer open, as it did before the column became click-through. Sizing the picture box to the column with `object-contain` would paint the same pixels but reserve a viewport-tall frame under the header for a 24 px badge.

### Why selection overlays use text rectangles and not whole Range boxes

Comment focus removes the native selection, so the captured quote uses overlay
rectangles from text nodes merged per visual line. Whole Range rectangles also
include block boxes whose translucent overlaps create dark bands.

### Why selection placement uses the scroller and not the message bounds

The chat or BTW scroller bounds the menu so it stays away from the desktop drag
zone without covering the message's first lines. Placement prefers space above
or below the quote, hides while it is scrolled out of view, and tracks the
menu size as the comment and its dictation controls change. Whole-pixel
coordinates keep text sharp on non-retina screens.

### Why mobile comment focus is synchronous and not deferred

The editor mounts and focuses inside the tap's synchronous call stack because
iOS raises the soft keyboard only during that gesture. The visible composer's
scope is captured at the same time so later target changes cannot retarget it.

### Why quote capture waits for commenting and not every selection change

Anchoring reads the full message text. Capturing when the user commits to a
comment avoids repeating that work while they adjust the selection.

### Why animation choice is latched and not updated mid-transition

Virtualized history suppresses entrance animations while new content can animate.
The mount-time choice stays fixed because removing the wrapper mid-transition
cuts its translation short and makes the content jump.

### Why touch actions use sheets and not an always-visible row

Touch has no hover, and several minimum-size buttons push footer metadata onto
extra lines. Touch sheets reuse the pointer handlers; clipboard success uses a
toast because the sheet closes before a button can show its copied state.
Extension actions share one desktop menu to keep the hover row bounded.

### Why user expansion releases follow and not the sticky header

Expanding a regular prompt releases end-follow so its beginning stays visible.
A sticky turn header expands over its turn and keeps following the reply.
Only that header contains overscroll, since containing ordinary prompts prevents
wheel events from reaching the chat.

### Why user parts use positional keys and not optimistic part IDs

The server echo replaces optimistic part IDs. Positional keys keep the text
subtree mounted through that replacement, avoiding a blank frame and height jump.

### Why message containment avoids a compositor transform

The transcript scroller already has a compositor layer. Giving each message its
own layer with `translateZ(0)` adds GPU tiles without improving containment.

### Why full-answer images render source and not the visible row

A long answer can span several virtualized rows, and earlier text can be folded
or unmounted. Export renders every text part afresh so it includes the whole
reply and settled highlighting.

### Why the PNG carries the app's loaded fonts

The export SVG runs outside the chat document. Its font scanner can read
stylesheet rules, but the app loads its appearance fonts through `FontFace`.
The font loader registers each URL-based face at once and reads its data for
the SVG in the background, so the exporter can add it alongside stylesheet
fonts such as KaTeX, usually without another request on Save. The screen face
never waits for that read, so startup and terminal refits keep their timing.
Without the embedded copy, longer fallback glyphs can wrap inside a code chip
measured with the original font. A failed read is not kept: the image still
saves without that face, and the next Save reads it again. A face still loading when Save starts is waited for, up to 2 seconds, so the PNG embeds the face the layout was measured with.
The VS Code webview retains its existing font policy and skips the CDN prefetch.

### Why plan dialogs mount lazily and not on every streaming message

The dialog first mounts when opened, then stays mounted for its closing
animation. Unopened dialogs add no rendering work to streamed messages.

### Why preview overlays hold the row through the close animation

Closing a transcript preview clears `setImagePreviewOpen` immediately, as in
the React message. The list overlay stays mounted through the existing exit
motion so the same preview can finish closing and return focus to its opener
when focus was inside. The hold anchors to the message element, which survives
updates to individual attachment tiles and tool bodies. Disposing the message
closes its overlay immediately. A reopened preview of the same kind starts
closed for its first render so it can play the existing entrance motion
without keeping the previous dialog mounted between opens.

### Why footer facts use measurement and not width breakpoints

The model name's actual truncation determines whether lower-priority facts fit.
Container breakpoints cannot account for name length, and clipping a wrapped
second line leaves holes. Refitting follows text, container and font changes;
unchanged renders avoid the forced layout.

### Why copied links use runtime identity and not every window's address

Desktop and Capacitor window addresses do not open their sessions elsewhere, so
they copy native deep links. Web copies its own address. VS Code supplies no
message link because its private OpenCode sessions may be absent from desktop.
The sidebar's Copy session link follows the same rule through the same builder
(`lib/sessionLinkForm.ts`, `buildSessionTargetLink`), and VS Code hides it.

### Why dynamic diff previews use unified and not split layout

A chat preview's column is too narrow for side-by-side content. Dynamic layout
therefore resolves to unified, matching the walkthrough.
