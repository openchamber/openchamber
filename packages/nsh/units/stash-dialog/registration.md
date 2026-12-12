# stash-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { stashDialogFixtures } from "./fixtures/stash-dialog";
  ...stashDialogFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { stashDialogFixtures } from "./stash-dialog";
  ...stashDialogFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/views/git/StashDialog.tsx": {
      "module": "src/ui/stash-dialog.tsx",
      "exports": {
        "StashDialog": "StashDialog"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
  "alert": icon_alert,
```

## packages/nsh/DOCUMENTATION.md

```md
| Stash dialog | `packages/ui/src/components/views/git/StashDialog.tsx` | `src/ui/stash-dialog.tsx` | Uses the shared dialog's close control and shell. Each step draws its ordered marker as a text of its own before the step, where Chromium draws the list item's `::marker`, so the step's text starts where React's does. A non-Error rejection uses the existing translated Git action failure. No colocated React test. |
```

## Lifted props

- `sheet` supplies the presentation the React dialog derives from `@/lib/device`, through `useDeviceInfo` and `useTabletLayout`. It defaults to the desktop dialog.
- `availableWidth` optionally constrains the overlay to a centered frame. The React dialog reads the available width from its CSS layer. The native default is the full window.
- `defaultRestoreAfter` and `processing` expose the initial restore choice and an external processing lock. Their defaults use the same local state as React: restore selected, no operation running.
- StashDialog reads no external store. Errors go through the landed native `toast`.

## Needs from other units

- The native `DialogContent` close control needs a localized label and a `testID`. Its built-in English `Close` control remains available while processing, when the dismiss handler ignores it as React does.
- The native `DialogContent` shell lacks the React popup's vertical overflow scroller for a dialog taller than the viewport.

## Fixture capture

Each state registers its ID as a fixture name. A fixture mounts one modal so the overlay and focus trap only belong to that state. `stash-dialog` opens with restore selected. The interaction steps capture the error toast by submitting the real dialog against a rejecting fixture callback and cover recovery with a second submission.

Chromium draws the ordered markers as generated content, which its layout dump does not record. Each native step row draws the marker as a text of its own before the step's text, so the step texts compare with React's, and the strict comparison lists the marker texts apart with `--pseudo '^[0-9]+\.$'` (*Generated content* in DOCUMENTATION.md).
