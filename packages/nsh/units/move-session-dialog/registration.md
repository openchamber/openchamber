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
| Move session dialog | `components/session/MoveSessionDialog.tsx` | `src/ui/move-session-dialog.tsx`: ordered destinations, a disabled current folder and directory chooser | It reads the projects in sidebar order and moves the session tree itself; props replace both in fixtures; see `units/move-session-dialog/registration.md`. |
```

## Lifted props

- `projectsInSidebarOrder` overrides the app's own list for fixtures. By default the dialog reads the result of `useProjectsInSidebarOrder`, with the display name (`project.label` or `formatDirectoryName`) and display path (`formatPathForDisplay` with `useDirectoryStore.homeDirectory`) on each project. A caller that passes the prop provides the exact strings, including the `~/` abbreviation.
- `isVSCode` is the result of `isVSCodeRuntime`. It removes Choose folder without changing the project rows.
- `requestSessionTreeMove` overrides the move for fixtures and receives the highest available ancestor within the source folder, the original source path, and the chosen destination. By default the dialog runs `collectSessionMoveDescendants`, provides `buildSessionTreeMoveMessages` and calls the shared `requestSessionTreeMove` with the project move intent, which shows the toasts.

## Needs from other units

- `DirectoryExplorerDialog` receives `open`, `onOpenChange`, and `onProjectAdded`. The chooser returns the selected project's real path to the move dialog.
- React's `Current folder` string is attached to an icon that is hidden from accessibility. NSH draws the same check and the actual project button stays disabled.

The main fixture opens the regular project list. Separate reference entries cover closed, empty, VS Code, long RTL, and the folder chooser. No React tests are colocated with `MoveSessionDialog.tsx`.
