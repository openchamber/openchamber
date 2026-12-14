# Virtual rows

`draft-branch-picker` and `reference-filter-panel` call `useVirtualRows` under `useHook` and spread `listProps` onto an NSH `List` with their data as `each`. The list owns its scroll height, row measurement, viewport and recycling, replacing `virtualItems`, `totalSize`, `measureElement` and the React overscan option. Render rows from the native item's accessors rather than manual spacer positioning.

`initialOffset` selects the equivalent estimated starting row; the branch picker's offset is already a whole multiple of its row height. `scrollToIndex` skips fully visible rows and aligns a row below the viewport with its end, or a row above it with its start. The `listRef` also supports an explicit `scrollToOffset` when clearing a query.

There is no co-located React test. The caller integration still needs verification with recycled, mixed-height rows and keyboard navigation.
