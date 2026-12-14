## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileAccountKeysSheetFixture } from "./fixtures/mobile-account-keys-sheet";
  ["mobile-account-keys-sheet", MobileAccountKeysSheetFixture],
  ["mobile-account-keys-sheet-closed", MobileAccountKeysSheetFixture],
  ["mobile-account-keys-sheet-enrolment", MobileAccountKeysSheetFixture],
  ["mobile-account-keys-sheet-narrow", MobileAccountKeysSheetFixture],
  ["mobile-account-keys-sheet-rtl", MobileAccountKeysSheetFixture],
  ["mobile-account-keys-sheet-setup", MobileAccountKeysSheetFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MobileAccountKeysSheetFixture } from "./mobile-account-keys-sheet";
  ["mobile-account-keys-sheet", MobileAccountKeysSheetFixture],
  ["mobile-account-keys-sheet-closed", MobileAccountKeysSheetFixture],
  ["mobile-account-keys-sheet-enrolment", MobileAccountKeysSheetFixture],
  ["mobile-account-keys-sheet-narrow", MobileAccountKeysSheetFixture],
  ["mobile-account-keys-sheet-rtl", MobileAccountKeysSheetFixture],
  ["mobile-account-keys-sheet-setup", MobileAccountKeysSheetFixture],
```

## `packages/nsh/ui-units.json`

```json
    "apps/MobileAccountKeysSheet.tsx": {
      "module": "src/ui/mobile-account-keys-sheet.tsx",
      "exports": {
        "MobileAccountKeysSheet": "MobileAccountKeysSheet"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Mobile account keys sheet | `packages/ui/src/apps/MobileAccountKeysSheet.tsx` | `src/ui/mobile-account-keys-sheet.tsx`: setup and enrolment prompts use the shared mobile overlay and account keys panel | The account-keys prompt store and cancellation rollback stay with the caller; the sheet receives their results through props |
```

## Lifted props

- `prompt`: the active `AccountKeysPrompt` from `useAccountKeysPromptStore` in `packages/ui/src/lib/account/accountKeysPrompt.ts`. An omitted or null prompt leaves the sheet closed.
- `cancelAccountKeysPrompt`: the action from the same module. The caller supplies it with an active prompt to finish with `false` and roll back pending key changes.

## Needs from other units

- `AccountKeysPanel` from `src/ui/account-keys-panel.tsx` takes the original `prompt`. Its default without account storage must show the checking state. It owns storage, recovery, enrolment and their loading, empty, error and disabled controls.
- `MobileOverlayPanel` needs the Close button's `focus-visible` hover fill. React sets this in `packages/ui/src/styles/design-system.css`; the landed native Close button only sets its pointer hover fill.

## Fixture selection

The base fixture is the setup state. Both fixture registries also accept each state ID as a unit alias. Capture the narrow alias at a 320 px viewport on both sides so the full-window overlay follows the phone's width. The Arabic state loads the Arabic catalog and sets RTL. Open states provide no account keys, so the real panel draws its checking state.
