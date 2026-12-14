# Work status tasks

## Lifted props

- `todos`: `useSessionTodos(sessionId)` from `@/stores/useSessionTodosStore`. Supply the current session's list. A missing list or session renders nothing.
- `reportPresence`: the reporter from `components/chat/work-status/presenceContext.ts`. The Tasks section reports whether it has visible rows and clears its report on unmount. An omitted reporter does nothing.
- `expanded` and `onExpandedChange`: the Tasks entry in `workStatusExpandedSections` and its setter from `@/stores/useUIStore`, read by React's `WorkStatusCollapsibleSection`. Tasks defaults to expanded.
- `touch`: the value of `components/chat/work-status/touchContext.ts`. The default is the desktop layout.

## Needs from other units

`work-status-primitives` supplies the React `WorkStatusCollapsibleSection` and `WorkStatusRow` contracts, including the touch layout. The Tasks section passes `touch` to both and passes `expanded` and `onExpandedChange` to the disclosure. For a section `testID`, the disclosure uses that ID on the section and appends `-trigger`, `-title`, and `-summary` on those parts. For a row `testID`, the row uses that ID on its focusable tooltip trigger and appends `-tooltip` on its popup.

The disclosure exposes its title as the button name and its summary as the description. Click, Space and Enter toggle it. Keyboard focus stays on the button after toggling. On a collapsed desktop header, hover or keyboard-visible focus swaps the section icon for the directional chevron. React has no disabled Tasks control.

The read-only task rows are focusable when they have a tooltip. Hover after 300 ms or keyboard focus shows the full label; Escape closes it. A touch hold opens it after 600 ms, and release starts the 1.6 s close timer. The row stays read-only. NSH's base tooltip does not handle Escape and omits keyboard opening on macOS, so the shared row needs to handle those paths.

## Fixture states

The React disclosure stores one expansion value under `tasks`. The default fixture shows the expanded matrix. Select any state directly with React's `?state=<id>` or the NSH fixture's `host.params.state`, including the four saved collapsed states. The matrix shares one expansion value on both sides. Use `locale=ar` with the RTL frame to capture the Arabic heading.

## `packages/nsh/harness/Harness.tsx`

```tsx
import { WorkStatusTasksSectionFixture } from "./fixtures/work-status-tasks-section";
  ["work-status-tasks-section", WorkStatusTasksSectionFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { WorkStatusTasksSectionFixture } from "./work-status-tasks-section";
  ["work-status-tasks-section", WorkStatusTasksSectionFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/work-status/WorkStatusTasksSection.tsx": {
      "module": "src/ui/work-status-tasks-section.tsx",
      "exports": {
        "WorkStatusTasksSection": "WorkStatusTasksSection"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "list-check-2",
  "record-circle",
  "time",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_list_check_2 from "./list-check-2.svg";
import icon_record_circle from "./record-circle.svg";
import icon_time from "./time.svg";
  "list-check-2": icon_list_check_2,
  "record-circle": icon_record_circle,
  "time": icon_time,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Work status tasks | `packages/ui/src/components/chat/work-status/WorkStatusTasksSection.tsx` | `src/ui/work-status-tasks-section.tsx` | The caller supplies session todos and the panel presence reporter because their React modules are outside the shared-module registry. |
```
