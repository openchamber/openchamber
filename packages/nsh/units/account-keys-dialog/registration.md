# account-keys-dialog

## packages/nsh/harness/Harness.tsx

```tsx
import { AccountKeysDialogFixture } from "./fixtures/account-keys-dialog";
  ["account-keys-dialog", AccountKeysDialogFixture],
  ["account-keys-dialog-closed", AccountKeysDialogFixture],
  ["account-keys-dialog-enrolment", AccountKeysDialogFixture],
  ["account-keys-dialog-narrow", AccountKeysDialogFixture],
  ["account-keys-dialog-rtl", AccountKeysDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { AccountKeysDialogFixture } from "./account-keys-dialog";
  ["account-keys-dialog", AccountKeysDialogFixture],
  ["account-keys-dialog-closed", AccountKeysDialogFixture],
  ["account-keys-dialog-enrolment", AccountKeysDialogFixture],
  ["account-keys-dialog-narrow", AccountKeysDialogFixture],
  ["account-keys-dialog-rtl", AccountKeysDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/account/AccountKeysDialog.tsx": {
      "module": "src/ui/account-keys-dialog.tsx",
      "exports": {
        "AccountKeysDialog": "AccountKeysDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Account keys dialog | `sections/account/AccountKeysDialog.tsx` | `src/ui/account-keys-dialog.tsx`: controlled setup and enrolment prompts on the shared dialog | The host supplies the current prompt and cancels it through the account flow, which owns rollback. `account-keys-panel` owns the account storage states and actions. The shared native dialog owns close-button localization, focus, and overflow limitations. |
```

## Lifted props

- `prompt`: the result of `useAccountKeysPromptStore(state => state.prompt)` in `lib/account/accountKeysPrompt.ts`. Missing or `null` leaves the dialog closed. A live prompt carries its original `finish(ready)` callback to the panel. Changing `accountId` or `need` resets the panel; replacing a prompt with the same key preserves panel state.
- `cancelAccountKeysPrompt`: the action from `lib/account/accountKeysPrompt.ts`. The prompt owner supplies it with a live prompt and runs rollback there. The dialog does not substitute `finish(false)` for this action.
- `accountKeysPanelProps`: optional inputs forwarded to the ported `AccountKeysPanel` in `components/sections/account/AccountKeysPanel.tsx`. The panel defines the inputs it lifts; the dialog does not read their source modules. Without them the panel uses its defaults.

## Needs from other units

- `account-keys-panel` supplies `AccountKeysPanel` and owns loading, failure, readiness and key operations. Both dialog fixtures use its default checking state; the React fixture returns `not_launched` at the storage HTTP boundary to keep that state deterministic.
- `dialog` owns the close button. Its current API has no close-button test ID or localized close label. The headless test presses it by the shared `Close` label. The cross-runtime steps reach it with Tab and Enter when checking, with no panel action or input ahead of it. A shared close-button ID would also allow direct press and hover steps. The backdrop is verified headless with a press at its uncovered top-left; the interaction step format cannot specify an offset.
- `dialog` owns initial focus and focus return, keyboard-only focus styling, and scrollability. React initially focuses the first editable field or the popup and scrolls the whole popup when needed. The landed native dialog has no field-first focus policy or popup scroller; the account unit uses it unchanged.

## Capture

Each alias mounts a single modal so keyboard focus and backdrop presses go to the named state. Use a 256 × 600 viewport for `account-keys-dialog-narrow` and the default 1280 × 800 for the other aliases. The RTL alias loads Arabic before showing the dialog. The closed alias has a fixture-only launcher for the next prompt. There are no colocated React tests for `AccountKeysDialog`.
