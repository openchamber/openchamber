# Input

`events.ts` puts together `press.ts`, `pointer-events.ts`, `keys.ts`, `focus.ts`, `selection.ts` and `accessibility.ts`. Elements carry no listeners, except a blocking one for the wheel where `onWheel` may keep it from the browser. `patches/nsh/web-page-input.patch` lets the engine's player ask the layer first, from the player's own listeners on the root and the window, so every event has one order and one owner:

| Event | Who hears it | What ends it |
| --- | --- | --- |
| Keys | The player, then `keys.ts` | `keys()` of an element or a scope's Escape, a binding (`keymap.bind`), `captureKeys`, then the press of the focused control. What is left goes to the engine's views. |
| Press, long press, touch, pan, `drag()` | The player, then `press.ts` | The nearest element with a press handler, also a disabled one. `onTouch...` and `onMouseUp` bubble on into the views around the page. |
| Click, context menu, wheel, file drags | The player, then `press.ts`, `pointer-events.ts` | The first element that hears it |
| Hover, focus, scroll, selection | One listener each on `seam.root` or the document | Not consumed. The engine's own hover tracks only its views. |

Rules that are easy to break:

- `onPress` comes from the browser's `click`, never from `pointerup`, so a screen reader's press works. A long press, `drag()`, a pan, a responder and a finger that moved 10 px cancel it. A mouse may move inside what it presses, as in a browser, but a press that leaves text selected in it is none (React's `hasTextSelectionInside`). The engine drops every press that moved 10 px, also on a button, where React presses. A pointer that moved 10 px starts no long press.
- The nearer of a control and a `selectable` view decides: selectable text inside a control can be selected, the label of a control inside selectable text cannot. Otherwise a quick second click would select a word of the label, and that and the next press would be lost.
- A mouse press moves the focus as a browser does: to the nearest stop around it, without a ring, and away from the field or stop that had it when there is none. It stays where it is inside `focusable={false}`. A control that calls `preventDefault` on `mousedown` places the focus itself. A ring shows only if the last input was a key.
- Nothing inside a disabled view is pressed, and neither is what is around that view when the press was on a control inside.
- A part of the engine (`pieces/hosts.md`) comes before the page elements around it. `guestTakes(target, kind)` asks whether a view inside takes a press, wheel, menu or file drag; if it does, the elements around hear nothing. Everything around hears a key after the part, with `defaultPrevented` if the part captured it, but not one typed into a field, editor or terminal. Focus, hover and touches pass through, and a listener around a scroller inside observes its wheel. A page root inside a part is the page again: `partAround` takes the nearer of the two.
- `tabindex` that a component set itself, such as `-1` on the tabs of a strip, stays.
- The engine's field code reports `onFocus`, `onChange` and the like of a `.nsh-field`. `focus.ts` and `events.ts` leave them alone.
- The responder system (`seam.touches`) needs the engine. It starts with the first `onTouch...`, responder or `panActivation` prop. Everything else works before the engine has loaded.

For a component of the page: `events.also(element, name, handler)` adds a handler beside the app's, `events.keys(element, act)` takes keys before the control's press and ordinary bindings, `events.drag(element, start, touchAction)` follows a pointer. With a `touchAction` other than the default `none`, the browser still scrolls the page in that direction and ends the drag when it does. `focusScope(element, { trap, after, initial, restore, onEscape })` in `focus.ts` holds or orders the focus of a layer and gives it back; Escape goes to the newest of scopes and engine modals before any app binding, however new, unless focused content of that scope captures it (`captureKeys`). `adopt(element, parent)` makes events of a layer bubble to the element that opened it.

`loop pair tools/nsh-lab/loop/scenarios/page-events.mjs` plays every event in Chrome against what it should do. `page-settings-keys.mjs` compares the Tab order and the names a screen reader gets in Settings with React's.
