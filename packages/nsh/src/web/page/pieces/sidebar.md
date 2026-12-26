# Sidebar

`surface="sidebar"` draws the projects and sessions list, in the window's frame on the desktop and in the sessions drawer on a phone. The components are those of `src/ui`; the piece itself holds only the styles they need.

- On a phone the app runs in an `EngineArea` (`AppContent.tsx`), because `shell` covers only the desktop's frame. The drawer has a root of its own there: `<PageRoot surface="sidebar" over>` lies over its parent and lets touches through to it wherever none of its children stands.
- A page root is a stacking context (`isolation`), so the layers at its end, such as a dragged row, stay above everything in it whatever `z-index` that has.
- `ref.measure()` answers with the layout box, as the engine does, without the transforms on the element and around it (`laid-out.ts`). Drags read their rows while these are being moved. For a place on the screen, such as a menu's, use the element's rectangle.
- The window frame's columns, a chain of `flex-1` from the page root down, may be smaller than their content (`min-height: 0`), or the list would grow past the window and never scroll. `flex-1` itself stays plain CSS: with a basis of `0px` a dialog without a set height collapses.
- A menu whose button is `hidden`, as the project's on a desktop, takes no place in its row. The engine drops such an empty wrapper by itself; on the page it would still get the row's gap.
