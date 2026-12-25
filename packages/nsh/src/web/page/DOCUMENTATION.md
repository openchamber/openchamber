# Page DOM

In the browser NSH's engine (Wasm) owns every element and lays it out, and each step crosses between JavaScript and Wasm. Here the same compiled JSX makes elements of the page, which the browser lays out by CSS. Native apps never load a layer and do not change.

## Contracts

1. **Switch.** `surfaces.ts` names the parts of the app that can be drawn this way. Off is the engine's own drawing, untouched. `?page-dom=settings,chat` turns surfaces on for one load, `?page-dom=none` turns all off. The owner of a surface changes its default when the surface equals React.
2. **Root.** `<PageRoot surface="...">{() => ...}</PageRoot>` is the only place where page DOM starts. Its child is a function, because it has to run inside the page's owner. A root inside a root does nothing. It fills its parent.
3. **Engine half.** `patches/nsh/web-page-seam.patch` puts `__nsh_page` into the app's realm (`seam.ts` has its type). `rt.element`, `text`, `prop`, `insert`, `append` and `spread` go to the layer for what the layer owns. Signals, effects and owners are the engine's own graph, wherever it lives.
4. **Props.** `props.ts` holds a table from a prop to what it does. Add entries with `defineProps` from a file of your own. `on...` props go to `events.ts`, which hears events on the page's root; only events that do not bubble have a listener on the element.
5. **Components.** `definePageComponent("Dialog", ...)` registers a page version under the engine's name with the engine's props. Without one the engine draws the component beside the page root, in the same view. That is right for layers over a page and wrong for something in its flow.
6. **Refs.** App code gets a `ViewRef` as before. `elementOf(ref)` gives the element behind it, or nothing when the engine drew it.
7. **Classes.** The engine lets the later utility win, a stylesheet its own order. `classes(text)` drops what a later class overrides. It is a pure function of its text.
8. **Missing.** `lacks(what)` notes what the page cannot draw. `__pageLacks` in the app's realm lists it. Nothing is skipped silently.
9. `inPage()` tells app code whether what renders now is on the page. Use it only to leave out work that the engine needs and the browser does not, such as building rows over several frames.
10. **Looks.** `loop compare --native UNIT` draws a unit's fixture here and in the app's Linux window and names every box, line break, color and picture that differs ([how to read it](../../../../../tools/nsh-lab/loop/README.md#compare-page-dom-with-the-native-window)).

## Controls

`components/controls.ts` registers Checkbox, Radio, Button, Link, Collapsible, Slider, Tabs, the color picker's parts and FileDropZone. A part inside a control, such as a checkbox's indicator, has no ARIA state of its own. It carries `data-checked`, `data-indeterminate`, `data-selected` or `data-off`, which the variants `checked:`, `indeterminate:`, `selected:` and `disabled:` read beside the ARIA attributes. Keys and drags go through `keys` and `drags` of `components/kit.ts`. `Link` is an `a` with the `href` of a web, mail or phone address, so the browser opens it for a middle click or a click with a modifier key, and its press handler leaves those to it.

Noted by `lacks()` instead of drawn: vertical, logarithmic and range sliders, a slider's `renderThumb`, color formats other than hex, color channels other than hue, and a collapsible's `reveal`.

## Lists

`components/list.ts` is the engine's `List` with its props and its ref. Rows stand in the page's own flow, each in a cell known by its key, with spacers for the runs that are not built. `list-rows.ts` holds heights and keys and knows no elements.

- **Place.** The browser's scroll anchoring holds the row on screen while rows above it change. A row cut by the top edge is that row: what grows inside it moves what is under it, as in the engine. It anchors to a container, and so holds nothing, after a jump into rows that were not built. `keepPlace` moves the page then. While a finger drags, nothing writes `scrollTop`: the difference waits in a margin over the rows until the finger is gone and the page rests.
- **When.** `settle` builds, measures and places before the frame is painted: in the list's `ResizeObserver`, on scroll, and right after rows come or go, because `measure()` would otherwise see a list without its new rows.
- **Jumps.** A target holds until its row is measured and in place. An animated one ends when the reader uses the wheel, a finger, the pointer or a key.
- **Rows that stay.** Rows far off screen leave, except `keptIndices`, a row with focus and its neighbors, one under a finger, the ends of a selection, and what `keepRow(node)` holds until its answer is called. A popover opened from a row needs that.
- A list inside a row of another list watches that row too, so a size counts only for a cell the list itself holds.
- Nothing else may write the `scrollTop` of a list or set `overflow-anchor` in one.
- A text or picture that changes its height after its row was built needs no call. `lacks()` names what no list of the app uses: `horizontal`, `inverted`, `separator`, `numColumns`, `fitWidth`.

`scroll.ts` has the scrollbar that shows while scrolling, `scrollable`, and `onScrollDragStart` and `onScrollDragEnd` of a finger.

## Rules of the stylesheet

`utilities.generated.json` has a rule for each class word in `src`. After you add a class, run `~/.openchamber-nsh/loop sh 'cd packages/nsh && node tools/page-css/generate.mjs --print'` in your landing copy and save the output there. A class without a rule draws nothing on a surface that is on.

Two things cost far more than they look:

- An inherited property or an attribute that a rule with a descendant (`[aria-disabled] *`) names, changed on a whole page, restyles everything under it.
- A CSS mask costs a layer at every repaint around it. Tinted icons are therefore inline SVG in the text's color.
