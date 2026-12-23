# provider-accounts registration

## packages/nsh/harness/Harness.tsx

```
import { ProviderAccountsFixture } from "./fixtures/provider-accounts";
  ["provider-accounts", ProviderAccountsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ProviderAccountsFixture } from "./provider-accounts";
  ["provider-accounts", ProviderAccountsFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "key",
  "pencil",
  "user-3",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_key from "./key.svg";
import icon_pencil from "./pencil.svg";
import icon_user_3 from "./user-3.svg";
  "key": icon_key,
  "pencil": icon_pencil,
  "user-3": icon_user_3,
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/ProviderAccounts.tsx": {
      "module": "src/ui/provider-accounts.tsx",
      "exports": {
        "ProviderAccounts": "ProviderAccounts"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Provider accounts | `sections/providers/ProviderAccounts.tsx` | `src/ui/provider-accounts.tsx` on the ported button, input, dropdown and context menus: env and credential rows, the method / unused / added-on subtitle, renew results, Sign in, Sign in again, Check / renew and Use with their spinners, everything disabled while busy, rename in place (Return saves, Escape and Cancel cancel, an unchanged name cancels), remove | `divide-y` is a bottom border on every row but the last. `connectionNeedsAuth` (`providerAuth.ts`) and `openExternalUrl` (`lib/url`) are not admitted: lifted props; NSH's `openUrl` opens links when none is given. `dir="auto"` on the label is dropped (NSH takes the paragraph's direction from its first strong character). The context menu's items use the dropdown item's destructive variant for React's `text-destructive` class |
```

## Lifted props

- `connectionNeedsAuth?: (connection) => boolean` — `connectionNeedsAuth` from `components/sections/providers/providerAuth.ts` (not admitted). Absent: no connection counts as needing sign-in, so no warning subtitle or Sign in button.
- `openExternalUrl?: (url) => void` — `openExternalUrl` from `lib/url.ts` (not admitted). Absent: NSH's `openUrl`.

## Needs from other units

- `settings-section` (`src/ui/settings-section.tsx`, not written yet): `SETTINGS_ICON_BUTTON_CLASS`, imported as React exports it.
