# session-timeline-row-body: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SessionTimelineRowBodyFixture } from "./fixtures/session-timeline-row-body";
```

```tsx
  ["session-timeline-row-body", SessionTimelineRowBodyFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionTimelineRowBodyFixture } from "./session-timeline-row-body";
```

```ts
  ["session-timeline-row-body", SessionTimelineRowBodyFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/SessionTimelineRowBody.tsx": {
      "module": "src/ui/session-timeline-row-body.tsx",
      "exports": {
        "TimelineProjectIcon": "TimelineProjectIcon",
        "TimelineProjectName": "TimelineProjectName",
        "RowPlaceSlot": "RowPlaceSlot",
        "SessionTimelineRowBody": "SessionTimelineRowBody"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "instance",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_instance from "./instance.svg";
```

```ts
  "instance": icon_instance,
```

`src/ui/icons/instance.svg` (written by `node tools/icons.mjs`) is committed.

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| session-timeline-row-body | `components/session/sidebar/sessions/SessionTimelineRowBody.tsx` | `src/ui/session-timeline-row-body.tsx` | `dir="auto"` is `writingDirection: "auto"`; `oc-ui-start-align` is `textAlign` from `getInlineStartSide(direction())`. Not ported: `@container` and `[--oc-actions-inset:1rem]` (NSH has no container queries or CSS custom properties; the caller's `actionsMaskClass` passes through as written), the `useThemeSystem` options of `ProjectIconImage` (the image URL is a lifted prop). React test "covered row metadata stays invisible while its menu is open" checks a caller class through Tailwind's compiled CSS; here `hideMetaOnHoverClass` is passed through unchanged and the fade belongs to the row unit that computes it. |
```

## Lifted props

| Prop | On | Stands for (packages/ui module) | Absent |
|---|---|---|---|
| `projectIconName` / `iconName` | `SessionTimelineRowBody` / `TimelineProjectIcon` | `PROJECT_ICON_MAP[project.icon]` (`lib/projectMeta.ts`) | the folder glyph |
| `projectIconColor` / `iconColor` | same | `resolveProjectColor(project.color)` (`lib/projectMeta.ts`) | muted foreground |
| `projectIconImageSrc` / `iconImageSrc` | same | `ProjectIconImage`'s object URL (`lib/projectMeta.ts`, `lib/runtimeObjectUrl.ts`, `contexts/useThemeSystem.ts`) | the glyph, as React shows its fallback until the URL loads |
| `projectDirectoryName` / `directoryName` | `SessionTimelineRowBody` / `TimelineProjectName` | `formatDirectoryName(project.path, null)` (`lib/utils.ts`) | no folder name; the label or `fallback` is used |
| `projectNamesShown` | `SessionTimelineRowBody` | `useZoneProjectNames()` (`components/session/sidebar/sessions/useZoneProjectNames.ts`, over `useProjectsStore`) | `false`, what React shows with one project or none |

## Needs from other units

- `sidebar-row-mark-tooltip` exports `SidebarRowMarkTooltip` with `renderTrigger(bindings)` instead of React's `RowMarkTooltip` with a child; this unit uses it as it is.

## Fixture notes

- The React fixture puts two projects in `useProjectsStore`, so every project row there names its project; the NSH fixture passes `projectNamesShown` for the same. The unnamed form (project icon with its label tooltip) is covered by the `timeline-project-icon-*` states.
- The React fixture tags each detailed row's lines (`-first-line`, `-second-line`) and an open tooltip (`<trigger id>-tooltip`, from the trigger with `data-popup-open`), and moves the tooltip's portal under `#fixture`.
