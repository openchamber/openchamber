# useDiffViewTreeLayout for NSH

`packages/ui/src/components/views/diffView/useDiffViewTreeLayout.ts` is ported to `src/ported/components/views/diffView/useDiffViewTreeLayout.ts`. The export keeps its name; it runs under `useHook` (`src/state/hooks`) and reads and writes `diffFileTreeWidth` in the admitted `stores/useUIStore` as React does, with the same 160 pt minimum and half-of-layout maximum.

## What was replaced

| React | NSH |
|---|---|
| `fileTreeLayoutRef: RefObject<HTMLDivElement>`, read through `clientWidth` | `fileTreeLayoutRef: RefObject<number>`, the layout's width, kept by `onFileTreeLayout` (the layout view's `onLayout`) |
| `handleFileTreeResizeStart(PointerEvent)` with `window` `pointermove`, `pointerup` and `pointercancel` listeners | `handleFileTreeResizeStart` for the grip's `onResponderGrant` (returns `true`), `handleFileTreeResizeMove` for `onResponderMove`, `handleFileTreeResizeEnd` for `onResponderRelease` and `onResponderTerminate` |
| `isRightToLeft(event.currentTarget)` | the optional `layoutDirection` argument, else the NSH locale's `direction()` |
| `handleFileTreeResizeKey(React.KeyboardEvent)` with `event.shiftKey` and `preventDefault` | `handleFileTreeResizeKey(KeyEvent)` with `event.modifiers.shift`; NSH key events have no default to prevent |

## Lifted props

- `layoutDirection?: "ltr" | "rtl"` stands for the element direction `isRightToLeft` reads from the DOM, for a grip in a subtree whose direction differs from the locale.

## Not ported

Nothing else. packages/ui has no test of this hook.

## Tests

`tests/ported/components/views/diffView/use-diff-view-tree-layout.test.tsx` covers the minimum, drag resizing clamped to the minimum and to half the layout, the dragging flag during a held drag, and the reversed drag in RTL.

## Importers

- `diff-view` (`components/views/DiffView.tsx`)
