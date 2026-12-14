# useFindHighlights / useShadowRootPass

The native `pierre-diff-viewer` (`components/views/PierreDiffViewer.tsx`) calls these exports under `useHook`. Pass a stable viewer target to both hooks. Its `paintFindHighlights(matches, currentIndex)` receives the original side, one-based line and span offsets; replace existing highlights on every call, including an empty array. The target's `subscribeToRows(listener)` should report native row publication or replacement and return an unsubscribe callback. Painting a highlight must not itself count as replacing rows.

The latest matches are replayed when a viewer becomes available. `useShadowRootPass` retains the exported name but now coalesces native row events by animation frame. It refreshes the viewer's dependent targets first, then reapplies search highlights. Suspending, changing the viewer, file or theme, or unmounting removes the subscription and pending frame. No shadow root or observer is needed.

The current `nsh/base` `DiffView` contract does not expose text-span painting or row-publication notifications. The viewer must supply this target from its own row renderer or a native diff range API. Passing `null` retains the requested matches for later replay but does not paint them. There is no colocated React test for either hook.
