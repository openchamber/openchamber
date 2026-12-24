# session-sidebar-rows registration

### packages/nsh/harness/Harness.tsx

```ts
import { SessionSidebarRowsFixture } from "./fixtures/session-sidebar-rows";
  ["session-sidebar-rows", SessionSidebarRowsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionSidebarRowsFixture } from "./session-sidebar-rows";
  ["session-sidebar-rows", SessionSidebarRowsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/sidebar/SessionSidebarRows.tsx": {
      "module": "src/ui/session-sidebar-rows.tsx",
      "exports": {
        "SessionSidebarRows": "SessionSidebarRows"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| session-sidebar-rows | `components/session/sidebar/SessionSidebarRows.tsx` | `src/ui/session-sidebar-rows.tsx` | NSH's `List` with `viewport="parent"` replaces `@tanstack/react-virtual`: it measures rows itself (one estimate of 32 pt instead of `estimateSessionSidebarRowSize` per row), keeps the visible rows in place when rows are inserted above (`maintainVisibleContentPosition`) instead of the scroll anchor of `findSessionSidebarScrollAnchor`, and reports the first visible row from `onViewableItemsChange`. The props are generic over the row (`Row`, any row with React's `key`, `kind` and `treeGuides`, `SessionSidebarRow` by default) and `model` needs only `rows` and `rowIndexByKey`. `scrollElement` is the `ScrollRef` around the list; the list never waits for it, so the pending first-24-rows render is gone. `scrollRequest` and `heldRowRef` scroll through `ListRef.scrollToIndex`; the two lists around it run `useScrollToMachineCheckout` (`src/ui/machine-checkout-scroll.ts`) and pass its scroll as a `scrollRequest` with `viewPosition: 0`. Not ported: `pinnedRowIndexes` (NSH's list decides which rows exist; it has no range extractor), `getStickyHeaderHeight` (only the anchor used it), the disclosure motion (ghost rows, clip and fade keyframes, sliding rows), `[&_[data-session-row-box]]:my-px` (a descendant selector) and the `data-sidebar-*` attributes. The project divider, an `::after` rule in React, is a view at the same place. React's `SessionSidebarRows.test.ts` tests `sessionSidebarVirtualization` and `sessionSidebarRowModel`, not this component; the port's test checks the spacing those rules give, the order and the first visible row. |
```

## Lifted props

- `sectionSpacingAfter`: `sectionSpacingAfter` of `components/session/sidebar/sessionSidebarVirtualization` (not admitted: its graph reaches Capacitor and the SDK through `sessionSidebarRowModel`). Absent, rows get no section spacing and no divider. `sectionWrapperClass` is drawn by the unit from it (the spacing class, and the divider when the spacing is `pb-3` before a project header and `projectDivider` is on).

## Needs from other units

- session-tree-guides: `SessionTreeGuides` with React's props (`guides`, `slotStartPx`), from `./session-tree-guides`; not written yet.
