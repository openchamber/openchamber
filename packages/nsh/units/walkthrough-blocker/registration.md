# walkthrough-blocker registration

### packages/nsh/harness/Harness.tsx

```ts
import { WalkthroughBlockerFixture } from "./fixtures/walkthrough-blocker";
  ["walkthrough-blocker", WalkthroughBlockerFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WalkthroughBlockerFixture } from "./walkthrough-blocker";
  ["walkthrough-blocker", WalkthroughBlockerFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/walkthrough/WalkthroughBlocker.tsx": {
      "module": "src/ui/walkthrough-blocker.tsx",
      "exports": {
        "WalkthroughBlocker": "WalkthroughBlocker"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| walkthrough-blocker | `components/views/walkthrough/WalkthroughBlocker.tsx` | `src/ui/walkthrough-blocker.tsx` | The title and description come from the `text` prop (React's `useWalkthroughBlockedText`, not admitted); the model metadata is read from `useConfigStore` through the state binding, and the override is saved with `updateDesktopSettings`. The title has the `header` role for React's `h3`. Not ported: the `console.warn` on a thrown save. React has no tests of this component. |
```

## Lifted props

- `text`: `useWalkthroughBlockedText({ reason, model, requiredChars, availableChars })` (`components/views/walkthrough/useWalkthroughBlockedText`, not admitted: no cases yet). Absent, the title and description are empty. The harness fixture computes it with the same keys.
- `callableProviders`: `useCallableModelProviders(canChooseModel)` (`hooks/useCallableModelProviders`); absent, `[]` as React's `providers ?? []`.

## Needs from other units

- model-selector: `ModelSelector` with React's `providerId`, `modelId`, `onChange(providerId, modelId)`, `allowedProviderIds`, `isModelAllowed`, `triggerTooltip`.
