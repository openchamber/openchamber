## `packages/nsh/harness/Harness.tsx`

```tsx
import { SessionWarmingCheckboxFixture } from "./fixtures/session-warming-checkbox";
  ["session-warming-checkbox", SessionWarmingCheckboxFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SessionWarmingCheckboxFixture } from "./session-warming-checkbox";
  ["session-warming-checkbox", SessionWarmingCheckboxFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/SessionWarmingCheckbox.tsx": {
      "module": "src/ui/session-warming-checkbox.tsx",
      "exports": {
        "SessionWarmingCheckbox": "SessionWarmingCheckbox"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Session warming checkbox | `packages/ui/src/components/sections/openchamber/SessionWarmingCheckbox.tsx` | `src/ui/session-warming-checkbox.tsx` | The host supplies the save request through `saveWarming` because `lib/runtime-fetch.ts` is outside the NSH shared module registry. React has no colocated tests. |
```

## Lifted props

- `saveWarming?: (enabled: boolean) => Promise<void>` replaces the write from `@/lib/runtime-fetch`. The caller sends `PUT /api/config/warming` with JSON `{ enabled }` and rejects if the response fails. An absent callback follows the failed-save path and rolls the row back.
- `initialWarming?: boolean | null` lets a caller supply an already-read warming value. `null` starts the row unchecked and disabled. When omitted, the row reads from the admitted `@/lib/opencode/client` and treats a missing `warming` field as off after a successful read.

## Needs from other units

- `settings-section` (W5) supplies `SettingsCheckboxRow` with React's props and a `testID` for the row. The verification fixtures expect `${testID}-checkbox` on its checkbox, `${testID}-checkbox-mark` on the checked mark, `${testID}-info` on the hint trigger, and `${testID}-tooltip` on the open hint.
- The row has toggle-button semantics and takes Enter and Space when focused. The inner checkbox has no independent name in React here. It toggles with Space; Enter leaves it alone. Its press must not activate the outer row. While disabled, both the row and checkbox skip keyboard navigation; the info trigger stays enabled.
- The info button uses `settings.common.infoAria` and exposes its expanded state. It opens on hover, keyboard focus, or click/tap. Escape and outside press dismiss it. The focus treatment, 8 px tooltip offset, and `max-w-sm` tooltip width come from the shared hint.
