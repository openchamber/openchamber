# Work status panel visibility

`src/ported/components/chat/work-status/useWorkStatusVisibility.ts` keeps the width constants, predicate, panel-zone store selectors and default visibility from the React hook. `effectiveDirectory` is the result of `useEffectiveDirectory`. This is the chat's actual directory, even when the card has no project to report on.

The native hook runs under `useHook`. Register `onAreaLayout` on the chat area shared by the transcript and both panels and pass `measuresChatArea: true`. Callers without that area give the row `rowRef` and `onRowLayout`. The ref's first native measurement also handles a row that mounts late. A stale ref cannot overwrite a newer layout event. A stable `pendingSidebarWidth` callback returns the current drawn sidebar width minus its target, as in React. Only changes across a width threshold update the hook's local state.

`WorkStatusPanel`, `VSCodeLayout` and `ContextPanel` consume the exported constants. `useWorkStatusPlacement` is the hook consumer; connect its row and the surrounding native chat area's layout events when porting that caller. The tests exercise native layout, the real zone store and the corresponding visibility cases from `useWorkStatusVisibility.test.ts`.
