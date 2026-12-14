# Account consent prompt registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { AccountConsentPromptFixture } from "./fixtures/account-consent-prompt";
import { accountConsentPromptStates } from "../src/ui/account-consent-prompt.states";
  ["account-consent-prompt", AccountConsentPromptFixture],
  ...accountConsentPromptStates.map(({ id }) => [id, AccountConsentPromptFixture] as const),
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { AccountConsentPromptFixture } from "./account-consent-prompt";
import { accountConsentPromptStates } from "../../../src/ui/account-consent-prompt.states";
  ["account-consent-prompt", AccountConsentPromptFixture],
  ...accountConsentPromptStates.map(({ id }) => [id, AccountConsentPromptFixture] as const),
```

## `packages/nsh/ui-units.json`

```jsonc
    "components/sections/machines/AccountConsentPrompt.tsx": {
      "module": "src/ui/account-consent-prompt.tsx",
      "exports": {
        "AccountConsentPrompt": "AccountConsentPrompt"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Account consent prompt | `sections/machines/AccountConsentPrompt.tsx` | `src/ui/account-consent-prompt.tsx`: controlled consent dialog, error announcement and per-action spinner | The host supplies request selection, expiry, submission and retry state from `useAccountConsentRequest`; the component makes no requests. The shared native dialog has no attached popup scroller. |
```

## Lifted props

All four props stand in for `@/hooks/useAccountConsentRequest`. The host supplies a live snapshot and owns request expiry, refresh and submission.

| Prop | Default | Contract |
|---|---|---|
| `current` | `null` | Active unexpired request, with `id`, `hub`, nullable `email` and `expiresAt`. |
| `answering` | `null` | The pending choice: `true` for Allow, `false` for Decline. |
| `failed` | `false` | The last answer failed and can be retried. |
| `answer` | No callback | Receives the current request ID and the explicit choice. |
| `bottomSheet` | Narrow native phone or tablet | The host can pass the resolved mobile and tablet-layout result used by the shared React dialog. |

## Needs from other units

The shared native `DialogContent` has no attached scroller for content taller than the window.

## Fixture selection

The fixture mounts one modal at a time so focus, Escape and backdrop presses reach it. `account-consent-prompt` shows the base state. Both registries also accept the full state ID as a unit key. To keep the base unit key, select a state with the React URL hash or `?state=`, or with the NSH `state` host param. Use each state's viewport from `src/ui/account-consent-prompt.states.ts`, including 390 × 800 for both the narrow desktop and mobile sheet.

The React fixture intercepts only the consent API. For the initial pending and failed states it presses the real button once against a held or failed request so the original hook reaches the same state. Subsequent interactions drive the real controls.
