# Shell

`surface="shell"` makes the browser window one page tree: header, rail, sidebar, chat, panels, pages, dialogs and Settings. They share one set of listeners, one focus order and one place for layers. It needs `sidebar`. The root is in `App.tsx`; the phone, the desktop and the mini chat window all stand inside it.

- **Surfaces inside it.** `<PageRoot surface="X">` directly under `shell` adds no element if X is on. If X is off, its children are the engine's, in an `EngineArea` of the same size, or in an `EngineLayer` for a root that lies `over` its parent. Everything under a surface that is on belongs to that surface: `context` draws Git and Files whatever their own switches say.
- **Pages without a surface**, such as Archive, Stats and Scheduled tasks, belong to `shell`, as do the dialogs.
- **Settings** opens over the window, so it has no root there. `LayerOf` in `AppRoot.tsx` leaves the whole Settings window to the engine if `settings` is off.
- **A place for popups.** `MainCollisionBoundary` holds a view that a menu must stay inside, and the page and the engine cannot measure each other's views. A surface left to the engine therefore gets a boundary of its own, except one that lies `over` its parent. Any other view handed down through a context needs the same care.
- **Toasts** are the engine's, each toaster in an `EngineLayer`, because `ToastStack` has no page version.
- **`Keyboard.dismiss()`** is carried out by the engine a moment later and takes the focus from whatever has it then. Do not call it before giving the focus to a part of the page.
- **Start.** `WhenStarted` holds back what needs the engine until the page's first frame is out and the engine is there, as `EngineArea` does for what the engine draws.

Check: `tools/nsh-lab/loop/scenarios/page-shell.mjs` compares the window with React's on the desktop and on a phone, with everything on and with the chat, the panels or Settings left to the engine.
