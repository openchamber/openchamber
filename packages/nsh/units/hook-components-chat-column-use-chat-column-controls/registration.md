# components/chat/column/useChatColumnControls.ts

NSH port: `src/ported/components/chat/column/useChatColumnControls.ts`. Same export and return fields, plus `composerInputRef`.

## Replaced

| React | NSH |
|---|---|
| `columnRootRef: RefObject<HTMLDivElement>` | `RefObject<ViewRef>`; the column's root view sets it with `ref` |
| `focusInput` of a pinned column: `columnRootRef.current.querySelector(CHAT_INPUT_EDITOR_SELECTOR).focus()` | `composerInputRef.current?.focus()`: the pinned column's composer passes its input's `InputRef` to the returned `composerInputRef`. No composer mounted: nothing happens, as React's optional chain |

Everything else (the pinned timeline dialog state, `openSession` through `setPinnedSelection`, the inherited actions for the main column) is React's code unchanged; `useChatColumnActions` and `useUIStore` are packages/ui's own.

## Depends on

- `components/chat/chatColumnSession.ts` (hooks layer, covered): the main column's `focusInput` is still packages/ui's `focusChatInput`, which queries the DOM and finds nothing in NSH. The NSH composer has to provide that action through `ChatColumnActionsContext` until `composer/editor/dom.ts` has a port.
- `useChatColumnSelection` (type only).

## Not ported

Nothing beyond the query: in React a pinned column with several editor nodes focuses the first; NSH's column has one composer input.

## Tests

packages/ui has no test for this module.

## Importers

- `components/chat/ChatContainer.tsx`: its column root view takes `columnRootRef`, its composer `composerInputRef`.
