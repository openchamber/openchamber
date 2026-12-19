# Chat messages

## Ownership

This module owns message bodies, transcript notices, selection menus, quote
highlights, attachment previews and message exports. `body/` composes message
actions and renderers. [Message parts](parts/DOCUMENTATION.md) owns individual
part rendering and tool rows; the neighbouring timeline owns virtualization,
turn projection and scroll-follow policy.

## Invariants

- A sent non-image attachment keeps its tile unless the same file has a
  visible prose chip that opens it. Both bodies check the rendered chip
  against the text clamp and the sticky header's scroll cutoff. If a focused
  tile is replaced, its chip takes focus. Later files with the same name keep
  their tiles because the chip opens the first matching file.
- A dispatched session's transcript row shows the status its child reported, which describes where the work stands; if the child made no report, the row shows how the turn ended.
- Quote highlights use the CSS Custom Highlight API without modifying rendered
  Markdown. Each column publishes and removes only its own marks; named browser
  highlights merge all owners because several columns can share a document.
- The highlight layer owns hover, popover and scroll-follow state so highlight
  activity does not re-render the chat column.
- A draft quote's number stands in an overlay inside the chat scroller, in
  content coordinates, so it scrolls with the text and needs no scroll work.
  `quoteCapsulePlacer.ts` picks a place free of text near the quote's first
  line and stays inside the quoted message's height and column.
- A change in the transcript costs what it can affect. A change in a marked
  message re-resolves its quotes. Any other change reads one line box per
  number, and the numbers are placed again only when one of those lines moved.
  Placing measures text only near the quotes (`REACH`), never the whole
  transcript.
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
  file of that name. A path note that stands in for its file stays. Both a text
  upload and its note have type `text/plain`. Check the path marker or the
  short prefix OpenCode retains before decoding a matching note, so the chat
  shows the text upload once and skips decoding its full contents.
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
- Rewind presentation follows the active server capability. While capability
  discovery is unknown, rewind controls are disabled. A server without
  conversation-only rewind gets one direct standard rewind; a capable server
  gets the 2-mode menu. The prompt row, subagent notice row and Timeline dialog
  use the same rule. Rewind capability never gates the separate More actions
  keyboard trigger; Arrow Up and Arrow Down open that menu in every capability
  state, and disabled Revert controls stay out of focus order.
- Image preview measurements belong to their URL. An effect-based reset can
  race the load event of a cached image and leave the viewer incorrectly sized.
- The picture viewer has two faces over one gallery session.
  `ToolOutputDialog` owns the "preview open" flag and the gallery
  (`useImagePreviewGallery`: a copy frozen at open, the selected occurrence by
  index, natural sizes per URL, loaded bytes per occurrence, Download and
  Share) and renders `ImagePreviewCard` on the tablet layout and wider, and
  `ImagePreviewPhone` below it. The zoom is kept per occurrence, so a layout
  flip while open keeps the picture and its zoom; another occurrence or a
  reopened viewer starts at fit. Openers pass the occurrence they opened, never
  a URL, because one gallery can hold the same picture twice.
- At fit a picture never grows past its natural size, in both viewers (#7870).
  The zoom range runs from fit to 8 × fit or 100%, whichever is larger, so a
  full-page screenshot reaches its real size; the math is in
  `imageViewerMath.ts` with its tests.
- In the card, the title row is as wide as the full zoomed frame whenever the
  picture can zoom, so −, + and Fit stay under the pointer when the card grows;
  the percent and Fit drop out when the row is too narrow
  (`imagePreviewLayout.ts`). The backdrop closes only on a completed,
  stationary click or tap on it, never on press, so a pinch or drag that starts
  beside a thin picture zooms instead of closing, and a drag that ends over the
  backdrop does not close.
- On the phone a tap never closes the viewer: it hides and shows the bar and
  the strip together. Each new opening shows the controls again, even when the
  previous one closed with them hidden. The picture fits and pans between the
  measured bar and strip heights, including the safe-area padding those bars
  reserve, and takes the full frame while they are hidden. A neighbouring
  page uses the same fitted geometry, including the offset between the bars, so
  selecting it does not jump. When the available frame grows, a zoom that falls
  below the new fit normalizes back to fit while a real zoom keeps its scale
  within the new range and pan bounds. Paging works only at
  fit, stops at both ends and mirrors
  in a right-to-left language; while zoomed a sideways move pans. Swipe down
  closes only from fit. In both viewers the finger left on the screen after a
  pinch pans a zoomed picture and never pages, closes or counts as a tap.
  While the system share sheet is open, touches on the viewer are ignored:
  on iOS the tap that closes the sheet also reaches the page.
- Gestures write the transform straight to the picture through `ImageStage`
  (`imageViewerStage.ts`) and write React state once when the gesture ends; a
  wheel gesture ends after a quiet interval. Spring-backs and releases run as
  sampled keyframes with linear easing, because CSS `linear()` easing runs on
  the main thread in iOS WebKit, and reduced motion skips them.
- `usePreviewDismissLayer` is the only Escape owner while the viewer is open.
  One physical press does one thing (key repeat is ignored); on a zoomed
  picture the first Escape or Back returns to fit and shows a hidden bar again.
  Back returns to fit; a deep link or notification that navigates away
  dismisses the viewer outright (`registerBackLayer(close, dismiss)`).
- In the desktop app, ⌘W and the menu's zoom commands reach the open viewer
  first (`registerCloseTabTarget` at priority 2, `lib/zoomCommands.ts`), so
  they zoom the picture and leave the app's text size alone. The theme
  provider asks the zoom registry before applying a zoom, because window
  listeners run in registration order and the provider's comes first. In a
  browser the viewer's own key handler takes the user's zoom bindings and
  stops them there: VS Code forwards every key from a webview to its window,
  even one already handled, so ⌘= would otherwise zoom VS Code as well.
- A protected picture (an address carrying an access key) reaches the picture
  element only as bytes its opener loaded, never as the keyed address, so the
  system's long-press menu, Download and Share can never hand the key out. A
  picture over 50 MB or 100 megapixels shows a "too large to preview" state
  instead of being decoded, with Download where the viewer holds the bytes. A
  protected picture is read only up to that limit (`AssetTooLargeError`), so
  it gets the same state without Download, never a Retry that would fail the
  same way, and its thumbnail shows the image icon like a failed one.
- The thumbnail strip draws each thumbnail once into a small bitmap, at most
  three decoding at a time, and drops it when it scrolls far off, so a long
  gallery never keeps full-size decodes. The strip is one tab stop; arrows,
  Home and End move along it.
- File names go through `pictureDisplayName` everywhere they show or are
  saved: bidi overrides and control characters removed, cut at 120
  characters, and a missing name or an address becomes "Image N".
- A checkerboard (`.oc-checkerboard`) sits under the picture box and each
  thumbnail, so transparent black and white artwork both stay visible.
- A quote popover's shadow belongs to the outer box that hugs its card. Keeping
  it off the backdrop-filter element preserves the card's matching radius.
- Download and Share in the viewer use the bytes the viewer shows, read from
  an owner-supplied loader or an inline data/object URL; the viewer does not
  fetch arbitrary remote or runtime asset URLs. `lib/pictureActions.ts` decides
  both per runtime: the native apps save to Photos or the Gallery through
  `lib/nativePictureSave.ts` and share through the system sheet, a phone or
  tablet browser downloads and shares where it can share files, a computer
  downloads only, VS Code offers neither. The native save contract is in
  [the mobile package](../../../../../mobile/DOCUMENTATION.md). Export geometry
  and the other save callers are documented in
  [message parts](parts/DOCUMENTATION.md#turn-footer-copy-and-image).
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

### Why the card's title row spans the zoomed frame

The Files preview never upscales, and a 64×64 image blown up to the viewport reads as blurry (#7870), so a small picture keeps its natural size. Its title row could not shrink to the picture's width without losing its controls, and once zoom arrived the row had a second job: the card grows to the full frame as soon as a zoom starts, and a row that widened with it would move −, + and Fit out from under the pointer between two presses. So the row takes the full frame's width from the start, and the maintainer chose that the row stays put and the frame grows downward to the strip. The price is a small icon under a wide title row. Only the title row and the frame take pointer events, so a click beside a small picture still reaches the backdrop.

### Why the phone fits between measured chrome and resets its hidden controls

The phone bars draw over the full-screen frame and include the device safe-area
padding, and the header height can change with the app's header token. Constant
56/64px insets left the picture's top and bottom edges under a bar on a tall
image, in fit as well as while panning. The phone now measures the rendered bar
and strip, fits the picture between them, and clamps 1:1, double tap and pan by
the same insets. Neighbouring pages are drawn with the active page's fitted
transform instead of their own `object-contain` box, which kept them full
screen until selection replaced them with the fitted page. Hiding the bars
gives the picture the whole frame. A zoom below the new fit becomes fit again
so the next double tap zooms in, while any larger zoom is clamped to the new
range maximum and its offsets scale with it before the pan clamp. The hidden
state lives in the viewer component,
which callers keep mounted between openings, so opening the dialog again resets
it to show the controls.

### Why the phone shows the picture full screen and a tap never closes it

The card wasted most of a phone screen and its round arrows covered the picture's edges, where a pan starts. Full screen leaves a lot of empty space around a small picture, where a stray tap closing the viewer would lose the user's place, so the tap toggles the bar and the strip instead, and closing has its own ways: the close button, swipe down, Back and Escape. The single tap waits out a possible double tap, so the bar reacts about a quarter of a second late.

### Why the system's long-press menu stays on over the picture

On a phone people save and share a picture with a long press. The viewer leaves `-webkit-touch-callout` alone on the picture and keeps the global touch rules off it; a long press that the system turns into its menu cancels the pan or swipe in progress, through the `touchcancel` it sends. This is safe only because protected pictures are shown from loaded bytes. Android's WebView shows no such menu, so in the Android app Download and Share are the way.

### Why quote numbers stand in an overlay and look for a free place

A number inside the Markdown would split its text nodes and change selection,
copy and the offsets quotes are found by. At a fixed offset above the quote it
covered the line above, which then could not be selected or clicked. A block
with no free place at all gets the place that covers the least text, so a
number is never dropped.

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

### Why rendered diff quotes use the selection's text

A browser can expose a collapsed document range for text selected inside the
diff's shadow root. The actual shadow range identifies the diff, and the
browser's selected text supplies its line breaks and indentation. WebKit and
Firefox have no `ShadowRoot.getSelection()`, so the shadow range comes from the
document selection's composed range there. When neither exposes it, the collapsed range
still points at the diff and the selected text is quoted as is.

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
