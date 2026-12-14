# Registration

## `packages/nsh/harness/Harness.tsx`

```ts
import { confirmDialogsFixtures } from "./fixtures/confirm-dialogs";
  ...confirmDialogsFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { confirmDialogsFixtures } from "./confirm-dialogs";
  ...confirmDialogsFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "components/session/sidebar/shell/ConfirmDialogs.tsx": {
      "module": "src/ui/confirm-dialogs.tsx",
      "exports": {
        "SessionDeleteConfirmDialog": "SessionDeleteConfirmDialog",
        "BulkSessionDeleteConfirmDialog": "BulkSessionDeleteConfirmDialog",
        "FolderDeleteConfirmDialog": "FolderDeleteConfirmDialog"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "checkbox",
  "checkbox-blank",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_checkbox from "./checkbox.svg";
import icon_checkbox_blank from "./checkbox-blank.svg";
  "checkbox": icon_checkbox,
  "checkbox-blank": icon_checkbox_blank,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Sidebar confirmation dialogs | `packages/ui/src/components/session/sidebar/shell/ConfirmDialogs.tsx` | `src/ui/confirm-dialogs.tsx`: single and bulk session archive or delete, and folder delete; callers own the selected request and the confirmation preference | Mobile sheet insets and slide motion depend on the shared native dialog. Native buttons do not have an HTML `type`. No colocated React tests. |
```

## Lifted props

`bottomSheet?: boolean` is the result of `useDeviceInfo().isMobile && !useTabletLayout().enabled` from `@/lib/device`, as used by React's `DialogContent`. It defaults to the centered desktop dialog.

## Needs from other units

The shared `src/ui/dialog/dialog.tsx` uses the fade for both forms and does not supply the phone sheet's bottom safe-area inset. This unit uses the shared dialog for presentation and `OverlayScroll` for content taller than the available height.

## Fixture selection

Each entry in `confirm-dialogs.states.ts` is registered under its own `id` in both runners. Open that ID to capture the state or start an interaction. A single modal per render keeps Base UI's focus trap, backdrop and outside-click handling active in the fixture. Use the declared viewport for `confirm-dialogs-narrow` and `confirm-dialogs-sheet`; all other captures use the normal 1280×800 viewport.
