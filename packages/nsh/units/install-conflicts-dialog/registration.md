# Install conflicts dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { InstallConflictsDialogFixture } from "./fixtures/install-conflicts-dialog";
  ["install-conflicts-dialog", InstallConflictsDialogFixture],
  ["install-conflicts-dialog-base", InstallConflictsDialogFixture],
  ["install-conflicts-dialog-closed", InstallConflictsDialogFixture],
  ["install-conflicts-dialog-empty", InstallConflictsDialogFixture],
  ["install-conflicts-dialog-narrow", InstallConflictsDialogFixture],
  ["install-conflicts-dialog-rtl", InstallConflictsDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { InstallConflictsDialogFixture } from "./install-conflicts-dialog";
  ["install-conflicts-dialog", InstallConflictsDialogFixture],
  ["install-conflicts-dialog-base", InstallConflictsDialogFixture],
  ["install-conflicts-dialog-closed", InstallConflictsDialogFixture],
  ["install-conflicts-dialog-empty", InstallConflictsDialogFixture],
  ["install-conflicts-dialog-narrow", InstallConflictsDialogFixture],
  ["install-conflicts-dialog-rtl", InstallConflictsDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/skills/catalog/InstallConflictsDialog.tsx": {
      "module": "src/ui/install-conflicts-dialog.tsx",
      "exports": {
        "InstallConflictsDialog": "InstallConflictsDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Install conflicts dialog | `sections/skills/catalog/InstallConflictsDialog.tsx` | `src/ui/install-conflicts-dialog.tsx`: defaults to skip on each opening or conflict-list replacement; supports individual and bulk decisions | Uses the native select's option checkmark, padding and keyboard bindings. The dialog primitive keeps its English close label and desktop layout. No React tests are specific to this module. |
```

## Lifted props

None.

## Needs from other units

- `select`: The port takes an `options` array. It has no `SelectContent`, `SelectItem` or `SelectTrigger` exports and accepts no JSX children. Match React's popup by allowing callers to hide the checkmark and trim the trailing option padding. React also maps Ctrl+N/P to Down/Up in the popup; the native select does not expose that mapping.
- `dialog`: Localize the close button's accessible name and select the phone sheet from the platform by default. The shared close button stays fixed while the body scrolls.

## Fixture states

Each state mounts its own modal through the fixture alias or the `state` parameter. Run the narrow state at a 390-point viewport so the shared dialog's responsive layout applies. The RTL state loads the Arabic catalog before opening. Replay `interactions.json` for the select popup, mixed and bulk decisions, keyboard navigation, and dismissal.
