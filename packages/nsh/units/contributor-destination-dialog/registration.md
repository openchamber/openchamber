# Contributor destination dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { contributorDestinationDialogFixtures } from "./fixtures/contributor-destination-dialog";
  ...contributorDestinationDialogFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { contributorDestinationDialogFixtures } from "./contributor-destination-dialog";
  ...contributorDestinationDialogFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/views/git/ContributorDestinationDialog.tsx": {
      "module": "src/ui/contributor-destination-dialog.tsx",
      "exports": {
        "ContributorDestinationDialog": "ContributorDestinationDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Contributor destination dialog | `packages/ui/src/components/views/git/ContributorDestinationDialog.tsx` | `src/ui/contributor-destination-dialog.tsx` | The shared native dialog's close button has a fixed English label and no test ID, and stays in place while the body scrolls. |
```

## Lifted props

- `getContributorDestinationLabelKey` supplies the label key from `components/views/git/contributorDestination.ts`. By default, the dialog uses the translation key with the server classification as its suffix.

## Needs from other units

- `dialog/dialog` needs a localized close label and a `closeButtonTestID` to capture and replay the shared close control. The behavior test can already press it by its accessible name.

## Fixture captures

Each state registers its ID as a fixture name so that only one native modal is open in each capture. Capture `contributor-destination-dialog-narrow` at 390 × 800, `contributor-destination-dialog-overflow` at 1280 × 240, and the other fixtures at 1280 × 800. The RTL fixture loads Arabic before opening.

The headless test clicks the backdrop in a corner. The interaction steps support pressing only the center of the tagged element, which is covered by the popup.
