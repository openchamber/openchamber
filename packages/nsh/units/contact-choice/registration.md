# Contact choice registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ContactChoiceFixture } from "./fixtures/contact-choice";
  ["contact-choice", ContactChoiceFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ContactChoiceFixture } from "./contact-choice";
  ["contact-choice", ContactChoiceFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/sharePages/ContactChoice.tsx": {
      "module": "src/ui/contact-choice.tsx",
      "exports": {
        "ContactChoice": "ContactChoice"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Contact choice | `chat/sharePages/ContactChoice.tsx` | `src/ui/contact-choice.tsx`: account warnings, link conversion, pending button, error toast and sharing refusal | The host supplies conversion and refusal classification because `lib/share-pages/api` is outside the NSH shared-module list. |
```

## Lifted props

- `convertSharePageRecipientToLink` stands for the conversion and the `isSharingTurnedOff` classification in `@/lib/share-pages/api`. The host returns `{ group }` on success, returns `{ turnedOff: error }` for the enterprise refusal, and rejects other errors. Without the host callback, the warning and button still render, and pressing the button shows the translated failure toast.

## Fixture states

- Both fixtures use the French catalog and explicitly mirror the RTL frame. The React fixture stubs the share-page endpoint so the real component controls its pending state and error toast. NSH can also display an already pending choice through `busy`.
