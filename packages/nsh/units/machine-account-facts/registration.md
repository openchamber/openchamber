## `packages/nsh/harness/Harness.tsx`

```tsx
import { MachineAccountNoticeFixture } from "./fixtures/machine-account-facts";
  ["machine-account-facts", MachineAccountNoticeFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MachineAccountNoticeFixture } from "./machine-account-facts";
  ["machine-account-facts", MachineAccountNoticeFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/machines/MachineAccountFacts.tsx": {
      "module": "src/ui/machine-account-facts.tsx",
      "exports": {
        "MachineAccountNotice": "MachineAccountNotice",
        "MachineAccountMenuItems": "MachineAccountMenuItems"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Machine account facts | `packages/ui/src/components/sections/machines/MachineAccountFacts.tsx` | `src/ui/machine-account-facts.tsx` | The account devices URL uses the shared helper. NSH opens it natively by default. The menu label uses the shared default typography until it accepts a styling override. |
```

## `packages/nsh/shared-modules.json`

```json
    "lib/account/accountDevicesUrl.ts": {
      "tests": [
        "../../nsh/tools/shared-ts/cases/lib/account/accountDevicesUrl.cases.js"
      ],
      "cases": 3
    },
```

## Lifted props

- `MachineAccountMenuItems.accountDevicesUrl`: Optional resolved devices URL; defaults to `accountDevicesUrl(account.siteUrl)`.
- `MachineAccountMenuItems.openExternalUrl`: Opener from `@/lib/url`. Defaults to NSH's `openUrl`; only HTTP and HTTPS URLs reach the opener.

## Needs from other units

- `dropdown-menu`: `DropdownMenuLabel` needs a text class override for React's `typography-micro font-normal` (12 px, 17 px line height, weight 400). Its current label uses 13.5 px, 20 px and weight 500, which also makes this menu taller.
