# Move session dialog

## packages/nsh/harness/Harness.tsx

```tsx
import { MoveSessionDialogFixture, moveSessionDialogVariants } from "./fixtures/move-session-dialog";
  ["move-session-dialog", MoveSessionDialogFixture],
  ...moveSessionDialogVariants,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { MoveSessionDialogFixture, moveSessionDialogVariants } from "./move-session-dialog";
  ["move-session-dialog", MoveSessionDialogFixture],
  ...moveSessionDialogVariants,
```

## packages/nsh/ui-units.json

```json
    "components/session/MoveSessionDialog.tsx": {
      "module": "src/ui/move-session-dialog.tsx",
      "exports": {
        "MoveSessionDialog": "MoveSessionDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Move session dialog | `components/session/MoveSessionDialog.tsx` | `src/ui/move-session-dialog.tsx`: ordered destinations, a disabled current folder and directory chooser | The owner supplies display paths and the session tree move operation; see `units/move-session-dialog/registration.md`. |
```

## Lifted props

- `projectsInSidebarOrder` is the result of `useProjectsInSidebarOrder`, with the display name (`project.label` or `formatDirectoryName`) and display path (`formatPathForDisplay` with `useDirectoryStore.homeDirectory`) on each project. Callers provide the exact strings, including the `~/` abbreviation.
- `isVSCode` is the result of `isVSCodeRuntime`. It removes Choose folder without changing the project rows.
- `requestSessionTreeMove` receives the highest available ancestor within the source folder, the original source path, and the chosen destination. The host runs `collectSessionMoveDescendants`, provides `buildSessionTreeMoveMessages` and calls `requestSessionTreeMove` with the project move intent. The host owns errors and notifications after the dialog closes.

## Needs from other units

- `DirectoryExplorerDialog` receives `open`, `onOpenChange`, and `onProjectAdded`. The chooser returns the selected project's real path to the move dialog.
- React's `Current folder` string is attached to an icon that is hidden from accessibility. NSH draws the same check and the actual project button stays disabled.

The main fixture opens the regular project list. Separate reference entries cover closed, empty, VS Code, long RTL, and the folder chooser. No React tests are colocated with `MoveSessionDialog.tsx`.
