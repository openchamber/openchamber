# hook: components/views/files/view/useFileClosing

Port: `src/ported/components/views/files/view/useFileClosing.tsx` (`useFileCloseState`, `useFileClosing`). Source only, not run.

## Replaced

- `rootRef: RefObject<HTMLDivElement | null>` becomes `RefObject<ViewRef | null>`: the Files view's unit puts it on its root `View` (`ref={(view) => { rootRef.current = view; }}`).
- `registerCloseTabTarget(close, rootRef)` gets an empty area (`{ current: null }`) instead of the root element. `lib/closeTabTarget` ranks targets of the same priority by the last `pointerdown` or `focus` inside each target's DOM area (`closest('[data-context-zone]')`, `contains`); NSH never fires those events on `window` and a `ViewRef` is no `Element`. The close-tab request itself (`openchamber:close-tab`, Electron's Ctrl/⌘+W) reaches the same listener through the window seam once the desktop bridge emits it (`emitToPackagesUi`).
- `saveAndContinue` continues only if the question it was asked in is still open. `useFileOpening` keeps a copy of the chosen node for each question, so that asking about the same file twice gives two questions. Discard stays available during a save, and in React the late save then closes or opens files a second time.
- Everything else (discard/save-and-continue, the pending draft close, the stale `pendingClose` check after saving, the close-target registration while visible) is React's code unchanged.

## Gap

With several close targets of priority 0 registered at once (the Files view beside another closable panel), React closes the one the user last clicked or focused; NSH closes the most recently registered one. Closing that gap needs a "last used" signal per target from NSH (a press or focus-in on the target's root view calling into `closeTabTarget`), which `lib/closeTabTarget` does not take today.

## Depends on

- `@/lib/closeTabTarget` and `@/lib/fileDrafts` are not in `shared-modules.json` yet: both need the shared-ts sweep (`closeTabTarget` reads `window` events the seam answers and `@/lib/desktop`; `fileDrafts` is a zustand store keyed by `getRuntimeKey`).
- Types come from packages/ui's sibling hooks through `import type` (no load edge).

## Tests

React has none for this module. Hosting it needs the Files view's other hooks (tabs, opening, saving, canvas); its behaviour is covered when the Files view unit's tests drive close, discard and save.

## Importers in packages/ui

`components/views/FilesView.tsx` (puts `rootRef` on its root `div`), `components/views/files/view/useFileOpening.tsx`, `renderFileDiscardDialog.tsx`, `useFileNavigation.tsx` (types).
