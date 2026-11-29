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
- Native row views receive live presentation state through `NativeContext`.
  Attachment citations and the attachment tiles resolve the same preview
  target before opening a file, navigating to an item, or showing a dialog.
  The row owns the preview overlay; its action portal handles no preview state.
- A caller can pass already projected `visibleParts`. During collapse,
  unchanged parts keep their DOM nodes so text selection and focus survive.
- The actions portal renders last in the shell. The title portal renders
  no DOM and publishes the source session title to the native footer.

## Decisions

### Why action and file controls stay React

The actions row uses the existing dropdown and mobile sheet, and its island
keeps the copy and pin feedback together. The attachment strip's box and
scroller are native, with the tooltip-wrapped tiles and measured scrollbar
as portals into those existing elements. The selection checkbox likewise
mounts into the native marker so selection CSS keeps its direct child.
