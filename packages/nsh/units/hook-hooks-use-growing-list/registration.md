# Growing picker list

`new-worktree-branch-picker` and `long-voice-picker` call `useGrowingList` under `useHook`. Register the actual scroll handle in `contentRef`. Feed `updateViewport(offset, height)` from viewport layout and scroll events. Feed `listEndRef` the end marker's vertical position relative to scroll content, or `null` when it is removed. Supply layout again when a query reset replaces the results, even if the marker's new coordinates match the old ones.

This replaces DOM ancestor lookup and `IntersectionObserver` with the native scroller and layout callbacks. Like the observer, the hook grows on entry into the viewport plus its 200 px margin, preserves explicit limit resets, and scrolls to the top when opening or changing the query. No direct React test file exists for this hook.
