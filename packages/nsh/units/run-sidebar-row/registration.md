# run-sidebar-row registration

## packages/nsh/harness/Harness.tsx

```tsx
import { RunSidebarRowFixture } from "./fixtures/run-sidebar-row";
```

```tsx
  ["run-sidebar-row", RunSidebarRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { RunSidebarRowFixture } from "./run-sidebar-row";
```

```ts
  ["run-sidebar-row", RunSidebarRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/RunSidebarRow.tsx": {
      "module": "src/ui/run-sidebar-row.tsx",
      "exports": {
        "RunSidebarRow": "RunSidebarRow"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "edit",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs` from `names.json`; the lines it adds:

```ts
import icon_edit from "./edit.svg";
```

```ts
  "edit": icon_edit,
```

## packages/nsh/DOCUMENTATION.md

```md
| Run sidebar row | `session/sidebar/sessions/RunSidebarRow.tsx` (indent from the shared `sessionTreeGeometry.ts`) | `src/ui/run-sidebar-row.tsx`: the compact and detailed row of a parallel run, its mark or expand chevron, title, provider logos (four at most), activity dot, lane count, the work toggle and the menu (open overview, rename, archive) as a dropdown and a context menu, rename in place (a double click or the menu; Return saves, the check saves, the cross cancels) | The run's work state and actions, the project and the collapsed activity state are lifted props (see the unit's `registration.md`); `ring-1` around a logo is a 1 pt border; `-space-x-1` is a negative start margin on every logo after the first; `group-has-[:focus-visible]` is `group-focus-within`; the `oc-actions-mask` text mask and `--oc-actions-reserve`; `isRowBoxClick` (a press on a child goes to that child in NSH) |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `work` | `useRunWork(run, laneNodes, NO_NAVIGATION)` (`isActive`, `sessionWorkEnabled`, `inWork`, `busy`, `open`, `openOverview`, `toggleWork`, `rename`, `archive`); the hook reads the UI, session and global session stores; absent, an idle row whose actions do nothing |
| `project` | `useProjectsStore` project of `projectId` in a detailed, mixed list |
| `activityState` | `useCollapsedSessionActivityState({ nodes: laneNodes, blockingSessionIds })` (`collapsedActivityState.ts`, not admitted) |

## Needs from other units

- `file-tree-row-parts`: `FileTreeChevron` with `expanded`.
- `collapsed-activity-indicator`: `CollapsedActivityIndicator` with `state`.
- `session-timeline-row-body`: `SessionTimelineRowBody` with React's props, `titleClassName` and `leadIconClassName` as `titleClass` and `leadIconClass`; this unit leaves out `actionsReserveClass` and `actionsMaskClass`, which only carry the CSS mask.
