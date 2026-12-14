# work-status-sections-dialog registration

### packages/nsh/harness/Harness.tsx

```tsx
import { WorkStatusSectionsDialogFixture } from "./fixtures/work-status-sections-dialog";
  ["work-status-sections-dialog", WorkStatusSectionsDialogFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusSectionsDialogFixture } from "./work-status-sections-dialog";
  ["work-status-sections-dialog", WorkStatusSectionsDialogFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusSectionsDialog.tsx": {
      "module": "src/ui/work-status-sections-dialog.tsx",
      "exports": {
        "WorkStatusSectionsDialog": "WorkStatusSectionsDialog"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "draggable",
```

### packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; `src/ui/icons/draggable.svg` is committed.

```ts
import icon_draggable from "./draggable.svg";
  "draggable": icon_draggable,
```

### packages/nsh/DOCUMENTATION.md

```md
| Work-status sections dialog | `chat/work-status/WorkStatusSectionsDialog.tsx` | `src/ui/work-status-sections-dialog.tsx`: the sections in the stored order (`sections.ts`, `useUIStore` through the binding), a checkbox row per section with the extension badge, Show all and the empty-panel warning, drag handles that reorder on drop (mouse after 8 pt, touch after a 200 ms hold within 6 pt, the rows between making room), Space/arrows/Space and Escape on a focused handle with screen reader announcements, Escape during a drag cancels it without closing the dialog; on the phone the Status tab's hidden list | dnd-kit: the drop target is the row whose middle is nearest the dragged row's, not `closestCenter` over droppable rects, and the drag has no drop animation; the extension sections and the unavailable sections are the host's (`extensionSections`, `unavailableSections`); the screen reader instructions are the handle's hint, not `aria-describedby` |
```

## Lifted props

- `extensionSections?: WorkStatusExtensionSections` stands for `useWorkStatusExtensionSections()` (`components/chat/work-status/useWorkStatusExtensionSections.ts`, the guests' status sections). Absent: no extension sections.
- `unavailableSections?: readonly WorkStatusSectionId[]` stands for `useUnavailableWorkStatusSections()` (`components/chat/work-status/useUnavailableWorkStatusSections.ts`: `usage` on the phone, `workflows` when workflows are off, `tasks` when the session's todo tool is off). Absent: none; the fixture passes `["workflows", "tasks"]`, what React computes for its seed.

`useWorkStatusHiddenSections()` is not lifted: its value is four selectors of `useUIStore`, which is admitted, and the unit reads them through the binding (`select`, `snapshot`).

## Needs from other units

- `settings-section` (W5): `SettingsCheckboxRow` with React's props (`checked`, `onChange`, `label`, `ariaLabel`, `settingsItem`, `className`), the pressed toggle role the tests find by label.
- `button`: a way to give the handle a ref or `onFocus`, and to spread a pan responder's handlers; the handle's gestures and focus live on a view around it.
