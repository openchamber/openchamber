# Page DOM

In the browser NSH's engine (Wasm) owns every element and lays it out, and each step crosses between JavaScript and Wasm. Here the same compiled JSX makes elements of the page, which the browser lays out by CSS. Native apps never load a layer and do not change.

## Contracts

1. **Switch.** `surfaces.ts` names the parts of the app that can be drawn this way. Off is the engine's own drawing, untouched. `?page-dom=settings,chat` turns surfaces on for one load, `?page-dom=none` turns all off. The owner of a surface changes its default when the surface equals React.
2. **Root.** `<PageRoot surface="...">{() => ...}</PageRoot>` is the only place where page DOM starts. Its child is a function, because it has to run inside the page's owner. It fills its parent. A root inside the `shell` root joins it if its surface is on, or gives its place to the engine if it is off (`pieces/shell.md`). Inside any other root a root does nothing.
3. **Engine half.** `patches/nsh/web-page-seam.patch` puts `__nsh_page` into the app's realm (`seam.ts` has its type). `rt.element`, `text`, `prop`, `insert`, `append` and `spread` go to the layer for what the layer owns. Signals, effects and owners are the engine's own graph, wherever it lives.
4. **Props.** `props.ts` holds a table from a prop to what it does. Add entries with `defineProps` from a file of your own. `on...` props go to `events.ts`, which hears events on the page's root; only events that do not bubble have a listener on the element. `contentOffset` (`start-place.ts`) scrolls once for each value it gets, as the engine does: a new scroller as it gets its first size and before it is painted, one already in the page after the current update. Later growth of the content moves nothing.
5. **Components.** `definePageComponent("Dialog", ...)` registers a page version under the engine's name with the engine's props. Without one the engine draws the component beside the page root, in the same view. That is right for layers over a page and wrong for something in its flow.
6. **Refs.** App code gets a `ViewRef` as before. `elementOf(ref)` gives the element behind it, or nothing when the engine drew it.
7. **Classes.** A class means what NSH's Tailwind makes of it, not what Tailwind's CSS does. `classes(text)` drops what a later class overrides, the stylesheet keeps the order of everything else. It is a pure function of its text. The variants read these attributes: `data-off` is the `disabled` prop, `data-checked`, `data-indeterminate` and `data-selected` are states that a control projects on its parts.
8. **Missing.** `lacks(what)` notes what the page cannot draw. `__pageLacks` in the app's realm lists it. Nothing is skipped silently.
9. `inPage()` tells app code whether what renders now is on the page. Use it only to leave out work that the engine needs and the browser does not, such as building rows over several frames.
10. **Looks.** `loop compare --native UNIT` draws a unit's fixture here and in the app's Linux window and names every box, line break, color and picture that differs ([how to read it](../../../../../tools/nsh-lab/loop/README.md#compare-page-dom-with-the-native-window)).

## Pieces

Each part of the layer is a piece with files of its own in `pieces/`: `NAME.ts` registers it and `NAME.md` describes it. Write there and leave `layer.ts`, `base-css.ts` and this file alone, so that two pieces never change the same lines.

A piece is a function that `layer.ts` calls once with the layer's kit (`piece.ts`), in the order of `pieces/index.ts`. It registers with `definePageComponent`, `definePageElement` (a tag), `defineProps` and `defineCss` (rules that come after the base ones and before the utilities).

Nor does a piece edit `dom.ts`, `seam.ts`, `props.ts`, `template.ts` or `piece.ts`. What it needs there it adds from its own files:

- Members of `PageElement`, `PageEvent`, `PageNode`, `PageDocument`, `PageWindow`, `PageStyle`, `PageFacts` and `PageSeam`: these are interfaces, so write `declare module "../dom" { interface PageFacts { anchor?: PageElement } }` (`"../seam"` for the seam) in `pieces/NAME.ts`. Make a new `PageFacts` member optional. Two pieces may name the same member only with the same type. A new `PageSeam` member is only a type here: the engine must also provide it, in a patch under `patches/nsh`.
- A prop: `defineProps`. One that the page may leave out without a word: `defineSilentProps`. One that a copy of a template would lose, because it does more than write an attribute: `defineUncopiedProps`.
- A root of its own, such as a layer over the page: `kit.root()`. It returns a styled element that stands nowhere yet, so the piece attaches it. If editors, terminals or diffs can appear inside, also give it a host view the way `page-root.tsx` does (`pageRoots`, `seam.hold`, `PageHost.Provider`). Otherwise they are placed in the page below.
- Types and guards that only the piece uses stay in its own files.

If none of these fits, ask the architect for a new extension point instead of editing a shared file.

`pieces/index.ts` already names every planned piece, some of them still empty. Lines added next to each other clash in the landing queue, so for a new piece land its empty file and its line in the index first.

## Start before the engine

With `shell` and `sidebar` on, the app runs while the engine still loads, and the window's frame and sidebar are drawn by the page alone. `shell` does nothing without `sidebar`. The engine's side is `patches/nsh/web-start-before-engine.md`.

- `bundle.tsx` imports `start/` first. It answers for the native exports until the engine is there: storage, texts, the connection and requests to the app's own server. An export that answers without a promise must have an answer in `start/index.ts` or stand in `start/needs-engine.ts`, which refuses it by name. The type check fails on one that is in neither.
- The English texts load beside the saved state. `textsReady` in `start/` waits for them, or for the engine, which has its own copy. Nothing before it in `bundle.tsx` may read a text.
- Calls that give a promise, such as opening a session, wait and keep their order. A click made early takes effect once the engine is there.
- `EngineArea` is a place in the page for what the engine draws. `EngineLayer` is for dialogs and other parts that lie over the whole window. Both are empty until the engine is there, and both only return their children on a surface that is off. Both also wait for the page's first frame, once per load: the engine lays out the whole chat in one step, which would hold the sidebar back. A hidden page gets no frames, so there they do not wait. `WhenStarted` waits in the same way, but its children stay parts of the page.
- A menu, a popover or a dialog that the page draws opens at once. A shortcut waits for the engine in `early.js`, and the app stops the browser's own use of it at once.
- Text typed before its field is there waits in `app/composer/typed-ahead.ts`. Each key remembers where React would have put it: the dialog a shortcut asked for, the new-session draft or the chat. It is typed there key by key (`start/strokes.ts`), and an edit or Enter comes a turn after the text before it, since it acts on what the field made of that text. Meanwhile `redirectKeyToComposer` holds newer keys back, so they queue behind.
- The same file runs when the engine was there from the start, until the chat is open. The engine can swap the draft's field for the chat's inside a keydown, and the browser then has no field to put the letter in. Such a key waits for the new field, and keys pressed there meanwhile, Enter too, queue behind it. What was typed into the automatic draft goes to the chat through `app/composer/start-text.ts`; an older unsent new chat stays where it was.
- The first chat's composer does not take the focus from a control or field that was pressed before it was there (`start/first-focus.ts`). React's composer has had its focus by then, so the later press keeps it.
- A press meant for the draft's field can reach the page after the first chat took its place, where a file link may lie under the pointer. `start/early-field.ts` gives such a press to the chat's field: it lies where the draft's text area was, and it was made before the chat was drawn. The browser's time of the press decides, not the time the page handles it. A press made after that reaches the chat as usual, and the rule ends 1 s after the chat is drawn, since a press made before that is handled as soon as the page is free. Without a first chat no press is touched. React has no such rule, and native windows have none either.
- Typed text never takes the focus from an open dialog, menu or another field: then it is added to the composer's text without it. An automatic draft counts as the chat in the address, since it only stands in until that chat opens. If the reader left the place where they typed, the text goes into that chat's saved draft, or into the draft row of the project's new chat they had opened. If that chat has no known folder within 10 s, or there is no such chat, the composer on screen gets the text. Enter is never replayed outside the place where it was pressed.
- Session rows come from the engine's store, so the lists are empty until it is there.

## Rules of the stylesheet

`utilities.generated.json` has a rule for each class word in `src`. A new word fails the lint rule `openchamber/nsh-class-without-rule` until you run this in your landing copy and bring both generated files back, `src/web/page/utilities.generated.json` and `tests/ui/page-classes.cases.json`:

`~/.openchamber-nsh/loop sh 'cd packages/nsh && bun tools/page-css/generate.mjs'`

The generator stops at a word that has no rule. If NSH does not know the word either, add it to `IGNORED` in `generate.mjs`, so the page leaves it out as NSH does. If NSH knows it, it needs a rule in `OWN` and a merge group in `classes.ts`. NSH itself decides who is right: `cargo test --lib page_classes` in `ext/openchamber-native` asks its parser about the generated cases, `generate.mjs --all` first makes a case of every class string in `src`.

The sheet differs from Tailwind's in these ways:

- Its order is NSH's rank of variants (`engine.mjs`). Among rules of one rank a logical side or a single corner comes after the whole, in whatever order the text names them.
- `flex` makes a row and `grid` spreads its lines only as a default, below any class that sets the direction or the lines.
- A text breaks a word that does not fit its parent, also where the text alone decides its width, as in a small centered box. A text that shrinks in a row stops at its longest word.
- `var(--foreground)` inside a value reads the theme token, which the page calls `--p-foreground`.
- `disabled` and the interaction states read the element's own `data-off`: a disabled element has no hover, focus or press.
- `group-*` reads the nearest `group`, as NSH does, where Tailwind takes any one around the element. With three groups inside each other, of which only the middle one lacks the state, the innermost counts as without it. Its selectors end in the class itself and never in `*`, which would restyle everything under a group at each hover.
- A value known only at run time (`h-[${height}px]`, `bg-${token}/14`) has one rule per utility, `.h-\[\]`, that reads a custom property. `filled.ts` writes the property on the element. Lint fails on a utility without such a rule. A text size or a line height can't be filled in, because these follow the interface size.
- An element is `static` unless it holds an `absolute` child or follows one, in which case it is `relative`. So content is drawn above an `absolute` part before it, as in NSH. In other cases a positioned part that sticks out of its box covers the `static` ones after it, where NSH draws the later one on top: give those `relative`. Hundreds of positioned elements made each repaint, hit test and frame of a page dearer. A piece whose own rule makes a part `absolute` or `sticky` gives the parent `position:relative` itself. `offsetLeft` and `offsetTop` therefore count from some element further out: use `placeIn` for the place in the parent.
- Every rule weighs one class. The base rules in `base-css.ts` weigh nothing.
- `copy.ts` writes what Ctrl/Cmd+C gives other programs: the structure of the text without classes, controls or unselectable text. A copy within one reply carries `data-openchamber-copy`, so the composer pastes its plain text. `select-none` inside a selectable view keeps everything under it out of the selection and the copy (`pieces/events.ts`).
- `rem`, text sizes in px, their line heights and the normal weight follow the interface size and weight (`sized.ts`). Media queries do not.
- `corner-squircle` enlarges the radius classes that stand with it by the factor of NSH's web player and changes the shape of the corner.

Two things cost far more than they look:

- An inherited property or an attribute that a rule with a descendant (`[aria-disabled] *`) names, changed on a whole page, restyles everything under it.
- A CSS mask costs a layer at every repaint around it. Tinted icons are therefore inline SVG in the text's color.
