# MachineAccountDialog registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MachineAccountDialogFixture } from "./fixtures/machine-account-dialog";
import { machineAccountDialogStates } from "../src/ui/machine-account-dialog.states";
  ["machine-account-dialog", MachineAccountDialogFixture],
  ...machineAccountDialogStates.map(({ id }) => [id, MachineAccountDialogFixture] as const),
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MachineAccountDialogFixture } from "./machine-account-dialog";
import { machineAccountDialogStates } from "../../../src/ui/machine-account-dialog.states";
  ["machine-account-dialog", MachineAccountDialogFixture],
  ...machineAccountDialogStates.map(({ id }) => [id, MachineAccountDialogFixture] as const),
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/machines/MachineAccountDialog.tsx": {
      "module": "src/ui/machine-account-dialog.tsx",
      "exports": {
        "MachineAccountDialog": "MachineAccountDialog"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| MachineAccountDialog | `sections/machines/MachineAccountDialog.tsx` | `src/ui/machine-account-dialog.tsx`: sign-in, key approval, sync progress and errors, with distinct Cancel and dismiss actions | The host supplies the account job, polling, cancellation, error translation and browser launch. Native hover hints replace HTML `title`; the polite live region has no distinct `status` role. |
```

## Lifted props

| Prop | React source | Contract |
|---|---|---|
| `accountJob(machineId, autoStart)` | `hooks/useMachineAccountJob.ts` and `components/sections/machines/machine-error.ts` | A reactive read of the host's job, starting flag, localized request error, and start and confirm actions. The host reads the existing job before honoring `autoStart`, polls a running job every 1.5 seconds, and stops on close or runtime change. Without a host snapshot, the dialog shows the initial idle state. |
| `cancelMachineAccountJob(machineId)` | `lib/locations/machine-work-api.ts` | Cancel on the target. The dialog waits for the attempt, then closes even on failure. Escape, the backdrop and the close button dismiss without cancelling. |
| `openExternalUrl(url)` | `lib/url.ts` | Open the supplied verification URL after the host validates it as an external HTTP(S) URL. The complete URL takes precedence over the base URL. Without a host callback, no browser is launched. |
| `jobErrorText(error)` | `components/sections/machines/machine-error.ts` | Translate a job error code. Without a formatter the supplied error message is shown. |
| `presentation` | `components/ui/overlay-container.ts`, `lib/device.ts` via React `DialogContent` | Optional native layer bounds and sheet layout supplied by the host. The default is a centered dialog. |

## Needs from other units

`DialogContent` does not accept a localized label or a test ID for its built-in close button. The unit provides its localized close control inside the landed dialog, which still owns modality, backdrop and keyboard dismissal.

## Verification notes

The matrix uses Ukrainian strings and includes a narrow frame and mirrored RTL geometry. Capture the full matrix at 1700 × 2400; the default 1280 × 800 screenshot cuts it off. Each state ID can also be opened as a fixture name or passed as `case`, so an interaction starts with one active modal. The standalone RTL fixture uses Arabic.

The native dialog announces changes through a polite live region. NSH has no distinct `status` or `listitem` role. HTML `title` is browser chrome, outside the React layout tree; the port uses native hover hints on the corresponding text. The close button's React label is screen-reader-only and the text test checks it through accessibility.

An empty step's trailing margin collapses into the following row gap in React. The native layout uses the row gap alone between steps and keeps the trailing margin inside the list when its last step has no detail.
