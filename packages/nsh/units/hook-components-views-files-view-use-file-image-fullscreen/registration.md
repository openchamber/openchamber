# hook: components/views/files/view/useFileImageFullscreen

Port: `src/ported/components/views/files/view/useFileImageFullscreen.tsx`. Tests: `tests/ported/components/views/files/view/useFileImageFullscreen.test.ts`. Source only, not run.

## Replaced

- `closeTabTarget(node: HTMLElement | null)`, React's callback ref with a cleanup return, takes a `ViewRef | null`. The fullscreen view calls it with its ref when it mounts and runs the returned unregister in its `cleanup` (NSH has no ref-cleanup return).
- `registerCloseTabTarget(close, { current: node }, 1)` registers with an empty area (`{ current: null }`): `lib/closeTabTarget` only uses the area to rank equal-priority targets by the last DOM pointer/focus, which NSH never fires on `window`. Priority 1 still puts the fullscreen ahead of the Files view's own priority 0 target, as in React. The close-tab request (`openchamber:close-tab`) reaches it through the window seam once the desktop bridge emits it.
- The open/available/keep decision is React's expression unchanged, moved into the exported pure `fileImageFullscreenState` so its tests run without a DOM; the hook calls it and keeps React's set-during-render reset.
- `useTabletLayout` (`@/lib/device`) runs unchanged on the window seam (`tests/window/seam.test.tsx` hosts it).

## Depends on

`@/lib/closeTabTarget` and `@/lib/device` are not in `shared-modules.json`; both need the shared-ts sweep before the import checker admits them.

## Tests

Ported from `useFileImageFullscreen.test.tsx`: offered and opened on request; hidden panel closes it for good; a step to a non-image closes it for good; an SVG in source mode stays open but is not offered; the empty selection between steps keeps it; the phone layout does not offer it (plus: a tablet layout does). Not ported: "the desktop close-tab event closes it", which needs the hook hosted with a fullscreen view and the desktop bridge emitting `openchamber:close-tab`; it belongs with the image fullscreen unit's test.

## Importers in packages/ui

`components/views/FilesView.tsx`, `components/views/files/view/useFileImageNavigation.tsx`, `useArtifactPreview.tsx`, `renderFileImageFullscreen.tsx` (puts `closeTabTarget` on the fullscreen container).
