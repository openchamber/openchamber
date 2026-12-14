# Mobile session list registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileSessionListFixture } from "./fixtures/mobile-session-list";
  ["mobile-session-list", MobileSessionListFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileSessionListFixture } from "./mobile-session-list";
  ["mobile-session-list", MobileSessionListFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/mobileSidebar/MobileSessionList.tsx": {
      "module": "src/ui/mobile-session-list.tsx",
      "exports": {
        "MobileSessionList": "MobileSessionList"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile session list | `apps/mobileSidebar/MobileSessionList.tsx` | `src/ui/mobile-session-list.tsx`: phone row routing, list scroll and rename pins, project and search actions | Sidebar context and unadmitted action helpers are supplied by the parent. Row gestures belong to the corresponding row units. |
```

## Lifted props

- `openId` and `closeSidebar` are the mobile sidebar context's opening request and close callback. Without an opening request the scroll stays where it is.
- `renamingKey` and `forgetUnlisted` reflect the mobile rows store. With no active rename, the list pins no row.
- `projectLabels` contains the `getProjectLabel` result per project; the fallback is the project's explicit label or normalized path.
- `workGroupKeys` contains the group keys accepted by `isGroupWork`; an unmarked group uses the ordinary group header.
- `toggleActivityZone`, `toggleProjectsCaption`, `applyShowControl`, `retryGroupStatus` and `grantGroupAccess` call the React list's unadmitted helpers with the row metadata. Consequently, actions retain access to the caller's list state and the proper child store.
- The row model's sidebar and search empty states carry native JSX. The desktop-only `page` row draws nothing as it does in React.

## Row and control dependencies

- `session-sidebar-rows` consumes the scroll API's `ScrollRef` and `scrollRequest` (index, open ID), pinned indexes, inset and render callback. It owns virtualization and the placement of the open target.
- All direct controls come from the row units. Caption and project toggles are named Expand or Collapse followed by the label and report expanded state. Press, Enter and Space toggle with focus remaining on the button. New session in the project is an independent button; it passes project ID and directory, then closes the sidebar. The menu's lead action adds `lead: true`.
- Search paging and archived disclosure are named buttons. They retain their active or archived section when forwarding the action.
- Section header and search-row units need to forward the passed test IDs to the actual buttons; the extra `newSessionTestID` marks the project header's add button. These selectors are used on both sides of the interaction captures.
- ScrollableOverlay has no CSS `overflow-anchor` switch. The shared sidebar row unit owns list anchoring and virtual placement.
