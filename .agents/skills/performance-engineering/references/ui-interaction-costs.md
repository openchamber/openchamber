# Cutting the cost of a UI interaction

Techniques and traps for making a toggle, open, close or list interaction cheaper: which renders, restyles and layouts it causes, and how to remove them. Worked examples: the Git panel (`components/views/git/DOCUMENTATION.md`), the context rail and the chat width during layout animations (`components/layout/DOCUMENTATION.md`).

Sections:

- Measuring an interaction
- Finding who renders and why
- Stopping a render cascade
- Shrinking a retained DOM
- Width animations beside the chat
- Changes that measured as no gain

## Measuring an interaction

- **Measure at the user's scale.** A Git panel with 3 changed files shows nothing; with 60 it showed 300 wasted row renders per toggle. Put the scale into the stand the measurement runs on: `profile:serve`'s `project/` is a plain repository, so commit real source files and then modify, delete and add some to get a changed-file list, and restore the directory afterwards (other compares reuse that root). Run beside the 120-turn session, because a long transcript is what re-wraps when the chat width changes.
- **`profile:toggle --surface <id>` is the scenario for any panel.** Its window ends at the transition end plus a tail; work that lands later (a status fetch, a settle restyle) falls outside, so read the per-recalc list from the trace before calling a toggle cheap.
- **On a busy machine, normalize instead of comparing milliseconds.** The same style recalc of 262 elements took 1.8 ms in one run and 5.9 ms in another. Divide the click task's script time by the time of a recalc of identical size inside the same task: that ratio separated three builds with no overlap where raw milliseconds overlapped completely.
- **A/B production builds.** Build each side once with `vite build --outDir <dir>` and serve it with `isolated-server.mjs --dist <dir>`, alternating sides run by run. The build in `packages/web/dist` from before an edit is a valid "before" when nothing else changed since.
- **An accessibility client changes the numbers.** When one is on (Chrome reports it in the toggle summary), every DOM change costs an accessibility pass, about 30 ms per panel toggle here. Use `--force-accessibility` on every run of a comparison, or on none.
- **Slice the CPU profile to the click task.** `profile:analyze` aggregates the whole run. To see what the click itself costs, take the input task's span from the trace (the `RunTask` around the click `EventDispatch`) and sum the CPU profile samples inside it per function.

## Finding who renders and why

- **Start from `--render-probe` origins.** `renderProbe.origins` names the component whose state or store change started each cascade and what rendered under it; `components[].changedProps` shows which prop or hook changed (`hook#46 object->object` is a hook returning a new object each time). Read them on the diagnostic build, where names survive.
- **`--render-probe-hook <Component>:<index>` names the setter** of a state hook, with its stack. A store hook shows no setters; for those, read `renderProbe.stores` (changed keys per store).
- **Find what restyles with invalidation tracking.** Add `--extra-categories disabled-by-default-devtools.timeline.invalidationTracking` and group the `*InvalidationTracking` events before each large `UpdateLayoutTree` by reason and node: an `inert` or class flip shows as "Invalidation set invalidates subtree" on the element that changed.
- **A forced layout in a profile is not always waste.** `getBoundingClientRect` during a commit can carry a style recalc the frame would do anyway; removing the read only moves it. Prove a saving with a before/after before keeping such a change.

## Stopping a render cascade

- **Memoized rows get values and one stable actions object.** Inline lambdas, a freshly built entry object and fresh JSX per row defeat `React.memo` on every parent render. Pass primitives, keep the row's entry object while it is field-for-field equal (remember the source record too, since one key can briefly hold two records), and route handlers through one object that reads the latest handlers from a ref (`useLatestRef`, `useStableCallback`).
- **A stable callback must never be called during render.** It reads the handler from the last commit, so a function the child calls while rendering (a predicate, a formatter) would answer with stale inputs. Pass such functions as plain props.
- **A memoized header needs every prop stable,** JSX props included: build them with `useMemo` over their real inputs, and keep optional actions `undefined` under exactly the old conditions.
- **dnd-kit's `SortableContext` re-renders every sortable item when its `items` array is new.** Memoize the id arrays.
- **Stores that reload equal data must keep the old object.** A reload on every open that set a new array re-rendered every subscriber twice per open. Compare and return the previous state when equal; do the same for effects that reset state on activation.
- **Stop when renders stop dominating.** Once the component render bodies in the click task are a few ms, the rest is store fan-out, commit and native work; further memoization buys nothing a user notices.

## Shrinking a retained DOM

- **A retained panel pays per element on every inherited flip.** `inert`, `pointer-events` and `user-select` changes restyle the whole subtree, and the accessibility tree serializes it again. Each `<use>` icon adds its shadow tree to the restyled count, over half of the elements in the Git panel.
- **Window long lists with a placeholder of the exact row height.** Render the full row only near the viewport (`useIntersectionRows`, 400 px overscan), and keep it full while it is focused, holds state the user made (an open comment, an expanded diff), or has been expanded once, so its state survives scrolling. Make the placeholder focusable and clickable, keep a pressed placeholder mounted until release, and register the row's wrapper, not its content, for scroll-to. Start the first screenful as full rows so the first paint shows no placeholders.
- **`useIntersectionRows` ignores entries while its scroller is hidden** and re-measures every row when it shows again, so a pane hidden behind another surface keeps its rows.
- **`content-visibility: auto` on rows did not lower the restyled count** of an inherited flip; it is no substitute for windowing here.

## Width animations beside the chat

- **The transcript re-wraps on every frame its width changes.** `usePinWidthThroughLayoutAnimation` gives the chat its end width on the click so it re-wraps once; layout after the click fell from about 1.1 ms to 0.2 ms per frame. The rules it follows, and why, are in `components/layout/DOCUMENTATION.md`.
- **Animations that run together need one duration.** A sidebar folding at 240 ms beside a panel at 180 ms made the chat between them narrower mid-animation than at either end. Keep one shared `LAYOUT_ANIMATION_MS`.
- **A size can arrive in a later commit.** An expanded panel's width and an auto-folded sidebar commit separately from the click; anything predicting an end state recomputes on each declared-width change (a `MutationObserver` on the animating elements' `style`), not once at the start.
- **Anchor fixed-width content at the edge that does not move.** Anchored at a moving edge, a centered column slides past its final place and jumps back.
- **Verify motion with per-frame geometry,** not screenshots: a `requestAnimationFrame` loop recording the chat column's width and left edge shows every re-wrap and every reversal of direction.

## Changes that measured as no gain

- `content-visibility: auto` on Git panel rows: same restyled element count.
- Skipping the sidebar `getBoundingClientRect` in `ContextPanel`'s layout effect: the time it showed was the style recalc the frame needs anyway.
- A full-window theme picture (`cover`, also `background-attachment: fixed`) on the area that resizes beside a sidebar toggle: headed `profile:toggle` on a production build showed no dropped frames and raster, paint and image paint within noise of a run without the picture. The theme `backdrop` layer exists so the picture holds still, not for frame time (`lib/theme/DOCUMENTATION.md`).
