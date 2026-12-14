# components/chat/column/useWorkStatusPlacement.ts

NSH port: `src/ported/components/chat/column/useWorkStatusPlacement.ts`. Same export and return fields.

## Replaced

| React | NSH |
|---|---|
| `columnRootRef: MutableRefObject<HTMLDivElement>`, `attachColumnRoot(node: HTMLDivElement \| null)` | `ViewRef`: `attachColumnRoot` is the column root view's `ref`, sets `columnRootRef` and hands the view to the visibility hook's `rowRef` |

The managed-chat and work-status directory decisions, the panel and overlay mount rules and the two store effects (`setWorkStatusPanelFits`, `setWorkStatusPanelVisible`, cleared on unmount, skipped for pinned columns) are React's code unchanged.

## Depends on

- `components/chat/work-status/useWorkStatusVisibility.ts` is hand work (a `ResizeObserver` on the `[data-chat-area]` ancestor of the row node). This module imports its port from `src/ported/components/chat/work-status/useWorkStatusVisibility.ts`, the path beside it, which does not exist yet: until it lands this file does not type-check. That port decides how the chat area's width reaches it (an `onLayout` handler beside `rowRef`); the column root then passes it on as well.
- `components/layout/rightSlot.ts`: packages/ui's store, run as is. `workStatusHost` is React's portal node; in NSH it stays whatever the right slot's port puts there (null until one does), and the panel goes into a slot signal rather than a portal.
- `lib/chatDirectories.ts`, `useUIStore`: packages/ui's own.

## Not ported

Nothing in this module itself.

## Tests

packages/ui has no test for this module.

## Importers

- `components/chat/ChatContainer.tsx`: the column root view takes `attachColumnRoot` as its `ref`.
