# Menu, ContextMenu, Select and Command

`components/menu.ts` draws `Menu`, `ContextMenu`, `Submenu`, `MenuItem` and `MenuSeparator`, `components/select.ts` draws `Select`, `components/command.ts` draws `Command`. Props, events and reasons are those of `nsh/base`. Placement, mounting and the ways in and out are popover's (`popover.md`). The rules without DOM, such as arrows, pages and typed letters, are in `stepping.ts`.

## Focus and keys

- The focused row has the real DOM focus, so the app's `focus:` and `focus-visible:` classes work on it. With no row focused the popup box has it, and every key goes through `events.keys` of the box.
- The mouse gives a row the focus only when it moves. A browser also reports moves when the list scrolls or opens under a resting mouse, and `followMouse` drops those.
- A level holds its rows by element. When the app makes the focused row again, the row at the same place takes the focus back. A row that comes late takes it if the opening asked for one (`level.wanted`).
- Closing gives the focus back to the control inside the trigger that had it, such as a button of a chat row, else to the trigger. A key still held opens nothing.
- A menu opened by a finger leaves the focus on its trigger, so that a phone's keyboard stays. The first Up or Down goes from there into the menu.
- Escape comes before the app's shortcuts (`events.md`). In a submenu it closes that submenu only. Tab closes everything and goes on from the trigger.
- One timer serves a whole menu: 120 ms to open a submenu, 300 ms to close one after the mouse went to another row.

## ContextMenu

- Opened by a right click or a held finger (400 ms, 10 px), it stands at that point. The inner trigger wins over one around it. A held finger ends the press under it with a `pointercancel`. The click of its lift counts for nothing, as it may land on the menu's backdrop.
- The app may answer `onOpenChange` later, up to a second. An opening nobody asked for stands at the trigger with its first row focused.

## Select

- Rows are drawn by the page's `List`, so a long list builds only what is in view. A key that reaches a row further away scrolls there, and the row takes the focus as it is built.
- On a phone or tablet it is the same small list at its field as on the desktop, as in React. A press outside closes it and still reaches what is under the finger.

## Command

- The search field keeps the DOM focus while the arrows move the highlight. The highlighted row has `data-focus`, which the `focus:` classes read beside `:focus`, and the field names it with `aria-activedescendant`.
- A new query highlights the first enabled row. New items keep the highlighted one while it is still there. A mouse at rest never takes the highlight.
- The app filters the items (`filterable={false}`). A `Command` that filters by itself or has no search field is named by `lacks()`.

## Differences from the engine

- Where a menu or submenu does not fit at the window's edge, it lines up with the other edge of its trigger, row or point if less of it would stick out there (`collisionAlign`), as in React. The engine does so for menus and context menus, and moves a submenu back only as far as needed.
- Right to left, a submenu opens to the left, the left arrow enters it and the right one leaves, as in React. The engine keeps the right side.
- `lacks()` notes what the app does not use: a menu or a Select as a sheet, a `searchable` or `cleanable` Select, `cover` and a backdrop's own looks.

`loop pair tools/nsh-lab/loop/scenarios/page-menu.mjs` plays them alone, `page-app-menus.mjs` plays the app's own menus against React with the page layer on and off.
