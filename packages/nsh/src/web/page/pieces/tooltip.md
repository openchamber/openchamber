# Tooltips

`components/tooltip.ts` draws the `tooltip` prop and `Tooltip` of nsh/base. The rules are the engine's (`overlay.rs` of nsh-core), motion is React's.

- **Costs nothing until needed.** `tooltip` is a lazy prop (`defineLazyProps`): the layer hands over its reader, also through `spread` and `layer.bind`. The reader runs when the mouse, a finger or the focus first comes to the trigger. Everything it made is disposed about 300 ms after the trigger is left and the hint is gone. So a hint that the app opens by itself (`open`) appears only while the pointer or the focus is there, or while it is still shown. Call `holdHint(view)` from `open-hint.ts` while the app itself wants it open, as the model picker does for the card beside its marked row. It returns the release.
- **`src/ui/tooltip.tsx` gives a function on the page and the built hint elsewhere** (`inPage()`), so with the switch off a hint keeps its state while its trigger's bindings change.
- **One set of listeners** on the page root serves all triggers. Do not add listeners to a trigger.
- **`Tooltip` is no element.** It leaves an empty comment that carries the hint, and works only as the value of a `tooltip` prop. Any other page element given as a tooltip is shown after 500 ms. A string or nothing shows nothing.
- **Mouse.** A hint comes after its `delay`. Within 300 ms of another one that was shown it comes at once and without motion, unless its delay is 0. What the page itself moves under a resting mouse waits until the mouse moves, except what a scroll brought there. A press hides the hint until the mouse leaves.
- **Keys.** Focus shows the nearest trigger's hint at once if the keyboard moved it. Return and Space hide it. Escape belongs to the app (`src/ui/tooltip-escape.ts`).
- **Touch** shows nothing by itself. The value is read at the first contact, so the app's long press (`src/ui/tooltip-hold.tsx`) finds it ready.
- **Screen readers.** While shown the box has `role="tooltip"` and the trigger's `aria-describedby` names it, unless it repeats the trigger's label. The engine never took a name from a hint, so neither does the page: an icon button needs its own label.
- **The pointer goes through a hint**, except parts of it with `pointer-events-auto`.

Check: `tools/nsh-lab/loop/scenarios/page-tooltip.mjs`.
