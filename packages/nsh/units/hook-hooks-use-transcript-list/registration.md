# Transcript list hook

`src/ported/hooks/useTranscriptList.ts` exports `useTranscriptList` and `NativeTimelineListHandle`. `message-list` is the direct consumer. `chat-viewport` and the native ports of the timeline scroll and message-list handle hooks consume the registered handle.

- Call it under `useHook`. Spread `binding().listProps` onto an NSH `List` and also pass `each={binding().listProps.each}`: a `List` does not follow new rows that arrive only through a spread. Attach `setScroller` to its ref, and forward header and footer `onLayout` through `onHeaderLayout` and `onFooterLayout`. The native list owns its row lifecycle and prepend anchoring; header and footer are native list slots.
- `rowGeometry` is the owner’s native row registry. Pass content-relative positions excluding the list header, sizes and row refs when available. Missing optional measurements return `undefined` and missing row refs return `null`, rather than inventing an estimated position. `getState` reads the latest scroll metrics without resubscribing the list on every event.
- React's browser-only row renderer, island hub, selection hold, observers, pointer anchor settling and code-action blur are not used. The native row and selection owners handle those lifetimes. Native sticky rows pin via `stickyHeaderIndices`; browser turn-group sticky boundaries are not reproduced by that API.
- Session/runtime changes replace the reported measurement and listener scope. The owner should key the list by that scope so the underlying scroll position and recycled row views are also isolated.
- The source has no adjacent tests. The written native behavior check uses real list refs and asserts registration, follow state, row keys and measured geometry. Runtime proof is deferred.
