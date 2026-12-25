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

## Pieces

Each part of the layer is a piece with files of its own in `pieces/`: `NAME.ts` registers it and `NAME.md` describes it. Write there and leave `layer.ts`, `base-css.ts` and this file alone, so that two pieces never change the same lines.

A piece is a function that `layer.ts` calls once with the layer's kit (`piece.ts`), in the order of `pieces/index.ts`. It registers with `definePageComponent`, `definePageElement` (a tag), `defineProps` and `defineCss` (rules that come after the base ones and before the utilities).

`pieces/index.ts` already names every planned piece, some of them still empty. Lines added next to each other clash in the landing queue, so for a new piece land its empty file and its line in the index first.

## Rules of the stylesheet

`utilities.generated.json` has a rule for each class word in `src`. After you add a class, run `~/.openchamber-nsh/loop sh 'cd packages/nsh && node tools/page-css/generate.mjs --print'` in your landing copy and save the output there. A class without a rule draws nothing on a surface that is on.

Two things cost far more than they look:

- An inherited property or an attribute that a rule with a descendant (`[aria-disabled] *`) names, changed on a whole page, restyles everything under it.
- A CSS mask costs a layer at every repaint around it. Tinted icons are therefore inline SVG in the text's color.
