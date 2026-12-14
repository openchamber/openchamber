## packages/nsh/harness/Harness.tsx

```tsx
import { LargeTextPasteChoiceFixture } from "./fixtures/large-text-paste-choice";
  ["large-text-paste-choice", LargeTextPasteChoiceFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { LargeTextPasteChoiceFixture } from "./large-text-paste-choice";
  ["large-text-paste-choice", LargeTextPasteChoiceFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/LargeTextPasteChoice.tsx": {
      "module": "src/ui/large-text-paste-choice.tsx",
      "exports": {
        "LargeTextPasteChoice": "LargeTextPasteChoice"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Large text paste choice | `packages/ui/src/components/chat/composer/ui/LargeTextPasteChoice.tsx` | `src/ui/large-text-paste-choice.tsx` | The DOM marker is only read by the web editor's refocus logic. Native focus and lifecycle events replace it. Native key events do not expose the IME composition flag or DOM propagation controls. The glass uses native blur and floating edges; backdrop saturation has no shared native equivalent. |
```

## Lifted props

None. The component reads translations from the NSH catalog, and class composition has no runtime dependency on `@/lib/utils`.

## Needs from other units

None.
