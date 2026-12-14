# Register the PIN prompt

## `packages/nsh/harness/Harness.tsx`

```tsx
import { PinPromptFixture } from "./fixtures/pin-prompt";
  ["pin-prompt", PinPromptFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { PinPromptFixture } from "./pin-prompt";
  ["pin-prompt", PinPromptFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/sharePages/received/PinPrompt.tsx": {
      "module": "src/ui/pin-prompt.tsx",
      "exports": {
        "PinPrompt": "PinPrompt"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| PIN prompt | `chat/sharePages/received/PinPrompt.tsx` | `src/ui/pin-prompt.tsx`: submit on completion, disable entry during the request, report the result, reset and refocus on an incorrect PIN while the page remains open | The host supplies the open operation and classifies sharing refusals. NSH has no `status` role; the status text uses a polite live region. `PinPrompt` has no React tests of its own. |
```

## Lifted props

- `openReceivedPage(receivedId, pin)` supplies the result of `@/lib/received-pages/api`. With no host operation, submission shows the same error as a failed open request.
- `isSharingTurnedOff(error)` supplies the classification from `@/lib/share-pages/api`. With no classifier, a rejected request shows the ordinary open error.

## Needs from other units

- `pin-field` supplies `PinField` with the React props, including `resetKey` (clear all six inputs and focus the first one, including on mount). For cross-runtime interaction playback, it needs a group `testID` and digit IDs `${testID}-digit-1` through `${testID}-digit-6`.

## Keyboard and accessibility

The PIN group contains six textboxes named "PIN digit {n}" in the current language. Click or Tab focuses a digit. Typing moves focus forward and completing the code submits it; Enter submits only when all six fields are filled. Backspace in an empty field clears and focuses the preceding field. A pending request disables all six fields and shows a decorative spinner. The hint and errors share a polite live region.

## Fixture states

The frames start with the hint and empty fields. `interactions.json` reaches partial entry, busy and disabled entry, both wrong-PIN counts, the ordinary request error, and the success, locked and sharing-disabled results through the real fields. The React fixture substitutes responses at `fetch`; the NSH fixture supplies the matching host operation. Both use the German catalog and include left-to-right, right-to-left and narrow frames.
