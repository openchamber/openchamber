# useRevealOnExpand

`reference-filter-panel` (`components/references/referenceFilterPanel.tsx`) imports the native hook and calls it through `useHook`. Give the hook a stable ref to the section's desktop `Scroll` as its third argument; bind the returned ref to the native section `View`.

On expansion, the native frame callback lets the new section content lay out before scrolling. Phone mode uses `ViewRef.reveal` with start alignment; native reveal walks the containing scroll views. Desktop mode scrolls the supplied menu viewport to its full content end, even if the expanded section isn't the last child. Closing or unmounting cancels a queued reveal. There is no colocated React test.
