# Mobile sessions sheet registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileSessionsSheetFixture } from "./fixtures/mobile-sessions-sheet";
```

```tsx
  ["mobile-sessions-sheet", MobileSessionsSheetFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MobileSessionsSheetFixture } from "./mobile-sessions-sheet";
```

```tsx
  ["mobile-sessions-sheet", MobileSessionsSheetFixture],
```

## `packages/nsh/ui-units.json`

```json
    "apps/MobileSessionsSheet.tsx": {
      "module": "src/ui/mobile-sessions-sheet.tsx",
      "exports": {
        "MobileSessionsSheet": "MobileSessionsSheet"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "check-double",
  "download",
  "drag-move-2",
```

## `packages/nsh/src/ui/icons/index.ts`

```tsx
import icon_check_double from "./check-double.svg";
import icon_download from "./download.svg";
import icon_drag_move_2 from "./drag-move-2.svg";
```

```tsx
  "check-double": icon_check_double,
  "download": icon_download,
  "drag-move-2": icon_drag_move_2,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `MobileSessionsSheet` | `packages/ui/src/apps/MobileSessionsSheet.tsx` | `src/ui/mobile-sessions-sheet.tsx` | Displays the mobile session drawer and inline sidebar, search, display and reorder controls, footer and project dialogs with runtime-owned settings and sidebar actions. |
```

## Lifted props

- `projects` and `manualProjects` carry the labelled projects and the sorted manual order. `reorderProjects` receives indexes in the original list, as in React. `hasChats`, `attentionFocus`, `settings`, `sessionWorkEnabled`, `customSections`, and `canMarkAllRead` carry the relevant session, feature and display-store reads. The host's `setSettings`, `setSectionHidden`, `markAllRead`, and `clearAttentionFocus` update those stores and persist the settings.
- `guestPages` and `onOpenGuestPage` carry the resolved registry pages, their authenticated artwork and the guest navigation action. `settingsShortcut` and `searchFailure` are formatted host results.
- `subscribeDirectoryRequest`, `onListActive`, `resetMobileRows`, `closeRevealedRow`, `edgeSwipeOwner`, `isComposing` and `registerRowActions` bridge runtime events, refresh/host seeding, selection or swipe ownership and the mobile row actions context. The host treats reconnect as refresh only when the list is active.
- `onSearchQueryChange` reports the query the list searches (`""` while the field is hidden) and its scope, which React's `SessionSidebar` reads from `phone` itself: the host builds its sidebar collection in search mode while the query is not empty. `searchScopes` carries `useSearchScopes`; without scopes the "Search in" menu is not drawn.
- `openNewSessionDraft` preserves the requested worktree/project choice. Sidebar, list, search/display and directory/project dialogs are the native child units.

## Needs from other units

- `session-search-input` does not expose a focus ref. The sidebar search toggle opens the field, and the user tabs into it; React moves focus there immediately.
- `oc-keyboard-inset-surface`, `oc-side-safe-area` and the footer keyboard rider use native keyboard height, safe-area insets and the same header dimensions instead of DOM CSS and portal state.
- Pointer and keyboard reorder are native. The proposed fixtures cover display, manual reorder, empty, drawer/sidebar, footer and narrow RTL states; the guest pages, row swipe and project-dialog branches still need host-backed fixture coverage.
