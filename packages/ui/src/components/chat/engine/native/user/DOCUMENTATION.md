# Native user messages

## Ownership

This view draws the user message inside a transcript row. It owns the message
shell, text and quote cards, waiting outline, selection marker, and prompt
origin. The transcript owns the row, its position and its lifetime.

## Invariants

- Row consumers read the same message, slice, bubble, and selection attributes
  as on `ChatMessage`. The renderer omits a view whose `hidden` flag is true.
- The first creation timestamp determines the pending steer grace period. A
  row chooses whether to animate when its shell first becomes visible.
- Collapsed text observes the clamped element and its natural children. A user
  expansion dispatches `openchamber:row-expand` before changing the clamp,
  except in a sticky prompt already stuck to its scroller.
- Text redrawn with the same content starts from the clamp it measured
  (`truncated`, `lines`), so Show more stays in place. The server's copy of a
  sent prompt redraws its parts; starting unmeasured dropped Show more for a
  frame, the row shrank under the end, and the browser cut the send's follow
  glide short, which then started again from rest.
- Collapsed text measures in a microtask after it is drawn, before the first
  paint, and again on the next frame. Unmeasured text counts as one line, so
  the quote cards that fit beside one line showed for a frame and widened the
  bubble before the measure hid them.
- Native row views receive live presentation state through `NativeContext`.
  Attachment citations and the attachment tiles resolve the same preview
  target before opening a file, navigating to an item, or showing a dialog.
  The tile strip follows the same rendered-chip visibility check as the
  React message body, including when the clamp changes after mount.
  Video posters stay visible beside captions. Both renderers omit the text
  only when every prose part consists of citations for files in the strip.
  The row owns the preview overlay separately from the action strip.
- A caller can pass already projected `visibleParts`. During collapse,
  unchanged parts keep their DOM nodes so text selection and focus survive.
- The native action strip renders last in the shell. A text prompt and its
  origin link mount no row islands when the menu or sheet is closed.
- A steer waiting in the inbox (pending, echoed by the server) lists Edit,
  Send after the current reply and Delete first in its More menu and sheet;
  they call `sync/pending-steer-actions.ts` with the composer that takes text
  back from this transcript (`composerTarget`). History actions stay locked.
- The origin title follows the newest live source session across directories,
  with the title carried by the prompt as a fallback. The row subscribes only
  while it shows an origin and unsubscribes when that origin changes or leaves.

## Decisions

### Why Electron remembers expanded prompts outside the row

A desktop row is disposed when its transcript is replaced or it scrolls out of the window. Remember explicitly expanded prompts by runtime, directory, session, message and slice so a rebuilt row is already expanded when scroll restoration measures it. The memory holds up to 1,000 keys and contains no prompt text or DOM.

### Why the action strip opens React overlays

Native buttons keep the existing visibility classes and send tooltip labels
to the list singleton. The desktop dropdown uses the native button as an
explicit anchor so it keeps the shared positioning, keyboard navigation and
menu items. Tab closes the portalled menu and resumes sequential focus from
the native trigger. Tablet and mobile keep the shared sheet. Pin state is
read from the store when the overlay opens and watched while it is open.

## Rewind actions

The desktop rewind menu uses the rewind arrow as its anchor, including for an
attachment-only prompt in Mini Chat. It stays open across harmless row updates
and closes when the row, prompt, or anchor leaves. The phone and tablet More
sheet lists both rewind actions directly.

### Which user content still uses row islands

The attachment box and scroller are native. The existing attachment tiles,
measured scrollbar, and selection checkbox still mount in their slots. A
received page uses a native inline button. It opens the same viewer as React.
