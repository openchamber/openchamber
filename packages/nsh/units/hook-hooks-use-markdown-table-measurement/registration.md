# useMarkdownTableMeasurement for NSH

`packages/ui/src/hooks/useMarkdownTableMeasurement.ts` is ported to `src/ported/hooks/useMarkdownTableMeasurement.ts`. The export keeps its name and its argument order; it runs under `useHook` (`src/state/hooks`).

## What was replaced

| React | NSH |
|---|---|
| `tableRef: RefObject<HTMLTableElement>` | `table: MeasuredLayout \| null`, the table view's size from its `onLayout` |
| `wrapper: RefObject<HTMLDivElement>`, whose parent (or the island host above it) is the measured container | `container: MeasuredLayout \| null`, the container view's size from its `onLayout`. The caller chooses the view: the island host has no NSH counterpart. |
| `ResizeObserver` on the container | the layout effect reruns when the container's width or height changes |
| `wrapper.closest('[data-scrollbar="chat"]')` observed when `measureChat` | the optional sixth argument `chatViewport`, the chat viewport's size; it is passed to `read` and watched only while `measureChat` is true |
| `read(table, container, view: Window)` reading the DOM | `read(table, container, chatViewport)` with the measured sizes. `getComputedStyle` and bounding rects become the caller's `onLayout` values. |

## Not ported

- The chat-column geometry `MarkdownTable` derives from `getComputedStyle` (column padding, viewport left edge) is the caller's to measure with `onLayout`; the hook carries no DOM reads.

## Lifted props

- `chatViewport?: MeasuredLayout | null` stands for the `[data-scrollbar="chat"]` element found through `closest`.

## Tests

packages/ui has no test of this hook. `tests/ported/hooks/use-markdown-table-measurement.test.tsx` covers measuring only once settled, measuring again on a container resize, and passing the chat viewport only with `measureChat`.

## Importers

- `markdown-table` (`components/chat/markdown/MarkdownTable.tsx`)
