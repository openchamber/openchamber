# Mobile sidebar section rows

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileSectionRowsFixture } from "./fixtures/mobile-section-rows";
["mobile-section-rows", MobileSectionRowsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MobileSectionRowsFixture } from "./mobile-section-rows";
["mobile-section-rows", MobileSectionRowsFixture],
```

## `packages/nsh/ui-units.json`

```json
"apps/mobileSidebar/MobileSectionRows.tsx": {
  "module": "src/ui/mobile-section-rows.tsx",
  "exports": {
    "MobileZoneHeader": "MobileZoneHeader",
    "MobileProjectsCaption": "MobileProjectsCaption",
    "MobileProjectHeader": "MobileProjectHeader",
    "MobileGroupHeader": "MobileGroupHeader",
    "MobileFolderRow": "MobileFolderRow",
    "MobileStatusRow": "MobileStatusRow"
  }
},
```

## `packages/nsh/src/ui/icons/names.json`

```json
"edit",
"folder-open",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_edit from "./edit.svg";
import icon_folder_open from "./folder-open.svg";
"edit": icon_edit,
"folder-open": icon_folder_open,
```

## `packages/nsh/theme/derived.json`

```json
"oc-group-label": "color-mix(in oklab, var(--foreground) 75%, var(--muted-foreground))",
```

Regenerate the theme files using the existing theme generator.

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `apps/mobileSidebar/MobileSectionRows.tsx` | `src/ui/mobile-section-rows.tsx` | Sidebar store, activity selection, remote machine lookup and trust actions are supplied by the sidebar owner. |
```

## Lifted props

- `rows`: the reveal/confirmation state and actions from `mobileSidebarState.ts`. When omitted, these rows share a reveal key, as in the React store.
- `actions`: `openProjectEdit` and `openNewWorktree` from `MobileSidebarActionsProvider`.
- `collapsedActivity`: the result of `useCollapsedSessionActivityState`. Omission draws no indicator.
- `toggleFolderCollapse`: the action from `useSessionFoldersStore`.
- `resumeOpenCodeFolder`: the result of `useResumeOpenCodeFolder`.
- `machineName`: the result of the machine lookup used by `FolderFailureText`. The regular folder failure text is used when no machine is found.

## Needs from other units

- `collapsed-activity-indicator` supplies `CollapsedActivityIndicator({ state })`.
- `mobile-session-swipe` supplies `MobileSwipeActionsRow` and `ROW_ACTION_SLOT_WIDTH`; `mobile-row-parts` supplies `MobileSwipeAction`. The fixture and tests name the row and both actions through `testID`.
- `mobile-row-menu` supplies the context menu trigger's keyboard and long-press handling; `mobile-project-icon` supplies the project icon at `size="xs"`; `file-tree-row-parts` supplies `FileTreeChevron`.

## Fixture and behavior notes

The React fixture seeds the real project, activity, machine, collapse, and swipe stores. The global swipe store permits one revealed key at a time. The armed state is reachable by pressing Remove in the revealed case and can also be opened directly in both fixtures with `case=mobile-section-rows-project-armed`. The interaction format cannot drag, so the fixture begins that sequence in the revealed state and the behavior test performs the swipe separately. The project header's React-only `data-active-project` marker has no visual rule.

There are no React tests of `MobileSectionRows.tsx`. The port adds tests for action arguments, keyboard activation, expanded state, confirmation, and the status rows' visible controls.
