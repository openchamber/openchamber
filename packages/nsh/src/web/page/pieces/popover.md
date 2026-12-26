# Layers over the page

`overlay.ts` is the stack of open layers, `position.ts` the placement (pure, the engine's rules), `presence.ts` the way in and out. `components/popover.ts` builds Popover, HoverCard and the `<Overlay>` element on them. Menu, Tooltip and Select use the same three.

- `overlays()` in `pieces/popover.ts` gives the stack. Call it when a layer opens, because it exists only once the pieces have started. `overlays().open({ from, options })` returns a layer with `box` for your content. `from` is a node at the layer's place in the app. It decides the root view, the direction, the parent for events and which layer this one is nested in. Options have the names of the engine's props. `anchor` is an element, a `ViewRef` of the page or of the engine, a point, a box, or a function that returns a rectangle in window coordinates for a shape of your own, such as a submenu beside its row.
- Each layer is an element of its own at the end of the root view it belongs to: `.nsh-root`, or the nearest `.nsh-modal` or `.pg-modal`. The engine appends its overlays to the same parent, so what opened last is on top, whoever drew it. Give no layer a `z-index`. What the app draws under a root view, and each layer, is a stacking context, so a `z-50` inside the app stays below every layer. A page dialog marks its root view with `pg-modal`.
- A layer opens in a microtask, once its place is in the document. `onPlaced` runs after the first placement, before the first frame. Measure and focus there.
- A press is inside a layer when it lands on the layer, on its anchor or trigger, on a layer opened from it, or on an engine layer that opened after it. Toasts (`layer="top"`) are outside.
- The size comes from the computed style, because a box that is scaled on its way in has a smaller rectangle than its layout. When `onPosition` changes the size, the layer is placed again on the side it already has.
- `createPresence` keeps a popup mounted until its own transitions end, two seconds at most. The starting class goes once the popup is placed, so the way in starts with the first frame.
- A layer opened from a row of a list keeps that row built (`keepRow`) until it closes.
- A popover gives the focus back to its trigger (`focusScope` in `focus.ts`), with the ring only after a key.
- A canvas, a web view or a video in a layer takes its size from its element and works as in the page. A layer has no host view of its own, so the engine takes the place of an editor, a terminal or a diff in it from the page below. No popover of the app has one directly inside. A dialog that does needs a host as in `page-root.tsx`.
- `<Overlay>` is an element, not a component. `element("overlay")` returns a comment that holds its place and passes props and children to the layer.

`tools/nsh-lab/loop/scenarios/page-popover.mjs` tries all of this in Chrome.
- The element a `Popover`, `Menu` or `Select` makes around its trigger has no box of its own (`data-through`), as in the engine. The trigger's margins and shrinking work against the app's own row. With a class or style other than `pointer-events-*` it is a normal box.
