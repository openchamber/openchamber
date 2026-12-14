## packages/nsh/harness/Harness.tsx

```tsx
import { LinkPromptFixture } from "./fixtures/link-prompt";
  ["link-prompt", LinkPromptFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { LinkPromptFixture } from "./link-prompt";
  ["link-prompt", LinkPromptFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/account/storage/LinkPrompt.tsx": {
      "module": "src/ui/link-prompt.tsx",
      "exports": {
        "LinkPrompt": "LinkPrompt"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Link prompt | `packages/ui/src/components/sections/account/storage/LinkPrompt.tsx` | `src/ui/link-prompt.tsx` | The unshared React enrolment hook stays in React. The native resource runs the caller's `checkCode`, or the caller can supply `check`. |
```

## Lifted props

- `check?: { link, result } | null` supplies the value from `@/hooks/useEnrolmentLinkCheck`, paired with the add-device link that was checked. When omitted, the native resource uses the existing `checkCode` callback. The result is ignored if its account, enrolment or code differs from the current link. An explicit `null` means there is no result yet.

## Needs from other units

None. The landed `Button` and `BusyDots` provide the controls and waiting indicator.
