# useScrollDismissedTooltip

Import `src/ported/components/session/sidebar/sessions/useScrollDismissedTooltip.ts` from `session-node-item` (`components/session/sidebar/sessions/SessionNodeItem.tsx`).

The containing list creates one `createTooltipScrollScope()` and calls its `onScroll` for native scroll events. Pass the same scope to all rows in that list, including virtualized rows mounted during a gesture. An outer scroll that also moves the list must notify that same scope. Independent lists use independent scopes.

Inside each row, call `useHook(() => useScrollDismissedTooltip(scope))`. Bind the returned `open` and `onOpenChange` to the row's controlled `Tooltip`. `actionsRef.current?.close()` still closes the hint. The hook needs no element reference because the list owner determines which rows moved. It records the same 150 ms settle window and only subscribes tooltips that are open. Omitting the scope leaves ordinary tooltip open and close behavior.

The three React tests map to native hover and scroll cases: close an open tooltip on the containing scroll, reject an open during the settle window and accept after it, and preserve the tooltip on unrelated scroll. The hook does not change the separate status-mark tooltips.
