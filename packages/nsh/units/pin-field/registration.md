# PIN field registration

## packages/nsh/harness/Harness.tsx

```tsx
import { PinFieldFixture } from "./fixtures/pin-field";
  ["pin-field", PinFieldFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PinFieldFixture } from "./pin-field";
  ["pin-field", PinFieldFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/sharePages/received/PinField.tsx": {
      "module": "src/ui/pin-field.tsx",
      "exports": {
        "PinField": "PinField"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| PIN field | `packages/ui/src/components/chat/sharePages/received/PinField.tsx` | `src/ui/pin-field.tsx`: six left-to-right native digit inputs with paste, autofill hints, and reset focus | The native input handles text selection and editing. There are no React tests of this module. |
```

## Lifted props

None.

## Needs from other units

None.
