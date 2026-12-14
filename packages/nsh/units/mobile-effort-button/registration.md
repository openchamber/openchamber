# Mobile effort button registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileEffortButtonFixture, mobileEffortButtonFixtureEntries } from "./fixtures/mobile-effort-button";
  ["mobile-effort-button", MobileEffortButtonFixture],
  ...mobileEffortButtonFixtureEntries,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { MobileEffortButtonFixture, mobileEffortButtonFixtureEntries } from "./mobile-effort-button";
  ["mobile-effort-button", MobileEffortButtonFixture],
  ...mobileEffortButtonFixtureEntries,
```

## packages/nsh/ui-units.json

```json
    "components/chat/MobileEffortButton.tsx": {
      "module": "src/ui/mobile-effort-button.tsx",
      "exports": {
        "MobileEffortButton": "MobileEffortButton"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| MobileEffortButton | `packages/ui/src/components/chat/MobileEffortButton.tsx` | `src/ui/mobile-effort-button.tsx` | NSH handles the 500 ms hold and its release as a native gesture. Browser event cancellation, including `touch-none`, mouse-down focus suppression and window-level click swallowing, has no direct counterpart. The parent owns the thinking sheet. |
```

## Lifted props

None. The component reads the admitted `@/stores/useConfigStore` directly. The native press recognizer takes the place of `@/lib/swallowGestureClick`.

## Fixture states

The default fixture shows the same model selection in three frames. The standalone fixture keys in `mobile-effort-button.states.ts` load each alternate model selection separately because the React config store is a singleton. The headless test uses `longPress` for the hold; the interaction JSON has no hold step.
