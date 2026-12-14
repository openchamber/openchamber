# Registration

## packages/nsh/harness/Harness.tsx

```tsx
import { sshConfirmationFixtures } from "./fixtures/use-ssh-confirmation";
  ...sshConfirmationFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { sshConfirmationFixtures } from "./use-ssh-confirmation";
  ...sshConfirmationFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/sections/remote-instances/useSshConfirmation.tsx": {
      "module": "src/ui/use-ssh-confirmation.tsx",
      "exports": {},
      "values": {
        "useSshConfirmation": "useSshConfirmation"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| SSH confirmation | `sections/remote-instances/useSshConfirmation.tsx` | `src/ui/use-ssh-confirmation.tsx`: Cancel takes focus; changing or leaving the machine abandons the request | The shared dialog's close button still has an English-only label and does not expose a test ID. |
```

## Lifted props

- `options.sheet`: the phone sheet decision from `@/lib/device` (`useDeviceInfo().isMobile && !useTabletLayout().enabled`) read by React's `DialogContent`. Omit on desktop for a centered dialog.

## Needs from other units

- `dialog`: translate the default Close accessible name with `dialog.common.actions.close` and expose a close button test ID. The port uses the shared control as it is.

## Fixture viewports

The fixture map registers the states by ID so each modal opens in its own window. Use 320×360 for `use-ssh-confirmation-narrow` and 390×844 for `use-ssh-confirmation-sheet` in both lanes. The other fixture entries use 1280×800.

The React fixture exposes the close button's existing screen-reader text as its accessible name, so the layout dump does not count it as painted text.
