---
name: drag-to-reorder
description: "Implement or change drag reordering in lists, tab strips or wrapping chips, including touch gestures and @dnd-kit drop behavior."
license: MIT
compatibility: opencode
---

# Drag to reorder

Use `packages/ui/src/components/chat/DraftPresetChips.tsx` for variable widths and `packages/ui/src/components/ui/sortable-tabs-strip.tsx` for scrollable tabs.

- Put the sortable ref and transition on the moving element. Use `CSS.Translate.toString(transform)` from `@dnd-kit/utilities`. `CSS.Transform` also scales the lifted item to its neighbour's width.
- Default to `rectSortingStrategy` for grids, wrapping or RTL horizontal rows. It tracks both axes so siblings can shift into another row. `horizontalListSortingStrategy` assumes a single row progressing rightward. Once chips wrap, they can overlap on a cross-row drag. Use it only for single-row LTR. Vertical lists use `verticalListSortingStrategy`.

## Click, swipe and hold

Keep attributes, listeners and `onClick` together on a clickable drag button. A mouse should start dragging after a small move, without a wait. On a phone the same movement can be the start of a scroll, so require a hold before dragging:

```tsx
const sensors = useSensors(
  useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
  useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
);
```

Use `touch-none` and usually `select-none` on a dedicated drag handle to prevent browser takeover. `touch-none` also blocks native scrolling starting there. Keep a swipe path for scrollable rows and test it on touch.

## Commit the move on drop

Use stable item IDs such as `type:name`. After the first move, an array index can refer to a different item. Resolve both IDs against current items in `onDragEnd`. A drop outside the list or an item removed during the drag should leave the list alone.

```tsx
if (!over || active.id === over.id) return;
const from = items.findIndex(item => item.id === active.id);
const to = items.findIndex(item => item.id === over.id);
if (from >= 0 && to >= 0) setItems(arrayMove(items, from, to));
```

Live `onDragOver` updates can move a different-sized box under the pointer and immediately reverse the move. Guard against that oscillation if physical reflow requires live updates. Otherwise commit once on drop. If wrapped feedback still overlaps, try a static layout with a line or gap at the drop position. Settle any open product choice before shipping the interaction.

## Verify

For shared gesture changes check desktop and touch. A click or tap still activates, quick swipes scroll and a hold drags. Across rows check width, reflow and one committed move per drop.

To inspect intermediate positions you can drive Chrome over CDP via `scripts/perf/cdp.mjs` and `CdpClient` against an isolated dev instance per `openchamber-change-discipline`. Send `Input.dispatchMouseEvent` with `mousePressed`, many `mouseMoved` steps 30 to 60 ms apart, then `mouseReleased`. Clip mid-drag frames with `Page.captureScreenshot`.

Sidebar rows use `[data-sidebar-row-key]`. Compare the DragOverlay `[inert][aria-hidden=true].cursor-grabbing` top with the pointer at each step. Create session folders with `POST /api/session-folders`. Dropping requires complete project folder authority in `folderAuthorityByOwner`. An isolated instance may never get it and the target stays disabled.
