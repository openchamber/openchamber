# Shared motion

## Ownership

This module owns spring timing, the shared frame loop (`springLoop.ts`), row disclosure geometry and content-size morphs. Components own their layout, and development tuning overrides only device-local development values.

## Invariants

- Size morphs measure layout dimensions because popup scale transforms distort bounding rectangles. The first reported layout establishes what the user actually saw after positioning caps the popup; later moves start at the last laid-out size, not a stale mount measurement.
- A content update with the same target continues the current move so virtualized row mounting cannot restart growth. Content changes retarget from the visible position, and clipping suppresses transient ellipses and overflow while the box moves.
- A text field's box (`useFieldHeightMorph`) also reacts to `class` and `style` changes below it, because a textarea grows through its inline height and a layout switch changes only classes; neither touches the content the plain morph watches. The morph's own `data-*-morphing` attribute is outside that filter, so setting it cannot restart the move.
- Callback refs start observation when portaled or conditional nodes arrive; ordinary refs are checked after commits because the node may mount after its owner. Hidden elements, unchanged dimensions and reduced-motion preferences produce no move.
- Disclosure fades follow the reveal boundary instead of an independent clock so the first visible rows appear as the gap opens. Closing text fades before the boundary crosses it to avoid overlapping readable rows.
- CSS times accept seconds as well as milliseconds because production minification changes units. Springs use their settle duration, and development tuning never changes production storage or runtime values.
- `stepCriticalSpring` is the exact solution of a critically damped spring (`omega = 2 * pi / duration`), so a step of any length lands where several shorter steps would, and the motion does not depend on the frame rate; a new target keeps the current value and velocity. A step longer than 50 ms is cut to 50 ms, so a stalled frame does not end a motion in one jump. The transcript's follow glide and its row heights use it.
- `frameLoop` runs every task's `read` before any task's `write` in one animation frame, so motions that measure and then set a size cost one layout per frame however many run. A task asked for again while its frame runs waits for the next frame.

## Decisions

### Why a frame loop of its own and not a callback per motion

With a callback per motion, a motion that measures after another has written a height forces a layout of the whole transcript, one per moving row per frame when several rows move. Running all reads first keeps the frame to the one layout the browser does anyway.
