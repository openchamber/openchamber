# Usage gift reset button

## Lifted props

- `activateGiftReset` supplies `@/lib/quota/fetchQuota`'s activation action. If absent, an activation takes the failure path. No reset or refresh is reported.
- `fetchProviderQuota` supplies the refresh action from `@/stores/useQuotaStore`. It runs only after activation succeeds. If absent, the host remains responsible for refreshing usage.

Expiry text uses NSH's existing `src/lib/timeFormat.ts` port. React reads the clock preference, but its medium date and short time call leaves `hour` unset, so the preference has no effect and both use the locale's default clock.

## Needs from other units

None. The tooltip uses the shared native popup. NSH has no separate tooltip accessibility role.

## Input and fixture coverage

The control is a button named "Gift limit reset" in English. A fresh limit appends the translated reason to its name. Fresh and pending buttons do not take focus or activate. Their surrounding tooltip trigger still responds to hover and to a touch or pen hold. Tab focuses the enabled button and shows its focus fill and tooltip. Enter and Space activate it; Escape closes the tooltip without moving focus. Hover and press use the current success or warning tint. The headless test covers the touch hold timer; the interaction manifest has no hold step.

The fixture uses the Arabic catalog and a mirrored frame. The React fixture starts a held activation for the pending row and opens the RTL row's tooltip using the real trigger. The success and failure scripts drive the component through its real React request flow with the response supplied at the transport boundary.

## packages/nsh/harness/Harness.tsx

```tsx
import { UsageGiftResetButtonFixture } from "./fixtures/usage-gift-reset-button";
  ["usage-gift-reset-button", UsageGiftResetButtonFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { UsageGiftResetButtonFixture } from "./usage-gift-reset-button";
  ["usage-gift-reset-button", UsageGiftResetButtonFixture],
```

## packages/nsh/ui-units.json

```json
    "components/usage/UsageGiftResetButton.tsx": {
      "module": "src/ui/usage-gift-reset-button.tsx",
      "exports": {
        "UsageGiftResetButton": "UsageGiftResetButton"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "gift",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_gift from "./gift.svg";
  "gift": icon_gift,
```

## packages/nsh/DOCUMENTATION.md

```md
| Usage gift reset button | `packages/ui/src/components/usage/UsageGiftResetButton.tsx` | `src/ui/usage-gift-reset-button.tsx`: expiry tint and tooltip, fresh-limit guard, activation progress, and success or failure feedback | The host supplies the quota actions. NSH has no separate tooltip accessibility role. React has no tests beside this component. |
```
