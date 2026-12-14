# components/chat/column/useStatusOverlayHeight.ts

NSH port: `src/ported/components/chat/column/useStatusOverlayHeight.ts`. Same export and return fields, plus `onStatusOverlayLayout`.

## Replaced

| React | NSH |
|---|---|
| `onStatusOverlayNode(node: HTMLDivElement \| null)` as the overlay's ref callback | `onStatusOverlayNode(node: ViewRef \| null)` as its `ref`: it measures once with `measure()`, as React's first `update()`. NSH never calls a ref with null, so the overlay calls `onStatusOverlayNode(null)` from its `cleanup`; the height drops to 0 as on React's unmount |
| `ResizeObserver` on the node, `getBoundingClientRect().height + 8` | `onStatusOverlayLayout` as the overlay's `onLayout`: `bounds.size.height + 8`, ignored while no node is attached |
| no `ResizeObserver` in the runtime: height 0 | not applicable: NSH always reports layout |

The 40-point floor, the 8-point gap and the change threshold of one point are React's.

## Not ported

`getBoundingClientRect` includes CSS transforms; NSH's `onLayout` and `measure()` report the frame without them. The status overlay has no transform in React's layout, so the heights agree.

## Tests

packages/ui has no test for this module.

## Importers

- `components/chat/ChatContainer.tsx`: the status overlay view takes `onStatusOverlayNode` and `onStatusOverlayLayout`; the composer reads `composerOverlayHeight`.
