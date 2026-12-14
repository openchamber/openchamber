# hook: components/chat/composer/ui/usePopupContainers

Port: `src/ported/components/chat/composer/ui/usePopupContainers.ts`. The export keeps its name and return shape (`container`, `collisionBoundary`, `sync`); the types are NSH's.

## Replaced

| packages/ui | NSH |
|---|---|
| `sync(target)` walks the DOM up from the trigger: the closest `[data-slot="dialog-content"], [role="dialog"]` becomes the popover's portal `container`, the closest `<main>` its `collisionBoundary` | an explicit no-op `sync(target: ViewRef \| null)`; `container` and `collisionBoundary` are always `null` |

Why null is right and not a stub: NSH's `<Overlay>` renders on the root view its anchor is in (the surface, or the dialog's own), so a popover opened from inside a dialog already lands in that dialog, which is what the container did. A ported popover passes neither to its `Overlay`.

## Not ported, and what a user sees

- The collision boundary. React keeps the project and branch popovers of the draft target selectors inside the chat's `<main>`, so they flip or shrink before covering the sidebar. NSH's `Overlay` fits within the window's safe area only: such a popover may extend over the sidebar where React would flip it. Closing that needs `Overlay` to take a bounding view, which NSH 0.9.0 does not have.

## Tests

None: packages/ui has no test of it, and the port holds no behavior to observe beyond constant nulls and a stable no-op.

## Importers in packages/ui

- `components/chat/composer/ui/DraftTargetSelectors.tsx` (project popover)
- `components/chat/composer/ui/DraftBranchPicker.tsx`
