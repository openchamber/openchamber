# UsageLimitResetButton registration

## packages/nsh/harness/Harness.tsx

```tsx
import { UsageLimitResetButtonFixture } from "./fixtures/usage-limit-reset-button";

  ["usage-limit-reset-button", UsageLimitResetButtonFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { UsageLimitResetButtonFixture } from "./usage-limit-reset-button";

  ["usage-limit-reset-button", UsageLimitResetButtonFixture],
```

## packages/nsh/ui-units.json

```json
    "components/usage/UsageLimitResetButton.tsx": {
      "module": "src/ui/usage-limit-reset-button.tsx",
      "exports": {
        "UsageLimitResetButton": "UsageLimitResetButton"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| UsageLimitResetButton | `packages/ui/src/components/usage/UsageLimitResetButton.tsx` | `src/ui/usage-limit-reset-button.tsx` | The host supplies quota spending, refresh and the formatted expiry. The native modal replaces the browser's `data-work-status-popup` event exclusion. The shared dialog close button still has an English accessibility label. |
```

## Lifted props

| Prop | React source | Contract |
|---|---|---|
| `isVSCode` | `@/lib/desktop` | Result of `isVSCodeRuntime()`. Omitted means false. |
| `until` | `@/lib/quota` | Localized result of `formatQuotaResetLabel`, recomputed by the caller when expiry, locale or time format changes. Omitted or empty means no expiry line. |
| `spendLimitReset` | `@/lib/quota/fetchQuota` | Spend for the named provider, reset, account and machine. Return `used`, `failed` or `unconfirmed`; include the original error description if available. Map `RESET_UNCONFIRMED`, a 5xx `QuotaActionError` with no code and unexpected errors to `unconfirmed`. A rejected call is also uncertain. With no action wired, confirmation reports a failure and consumes nothing. |
| `fetchProviderQuota` | `@/stores/useQuotaStore` | Refresh the same provider and machine. Invalidate after success or uncertainty. Omitted means no store refresh; `onSettled` still runs. |

## Needs from other units

- `dialog/dialog`: accept a translated close-button name and optional test ID. The port uses the shared close button now; its accessibility name is English.
- `tooltip`: the shared anchor follows pointer hover natively. Keyboard-triggered tooltips and touch or pen long presses on a desktop depend on support in that primitive. The interaction manifest has no long-press step.

## Proof coverage

The fixture states cover the four reset kinds, missing model and account, zero count, unavailable action, expiry, the narrow row and RTL. `interactions.json` reaches the hover, confirmation, localized, keyboard, pending and toast states through the same controls in both fixtures.

React has no test file for `UsageLimitResetButton.tsx`. `WorkStatusUsageSection.test.tsx` covers the control through its parent. The NSH test ports its confirmation, cancel, outcome, same-account spend and same-machine refresh assertions. Limit discovery, row placement and removing a consumed reset belong to the parent.
