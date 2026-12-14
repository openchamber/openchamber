# Mobile connection welcome

## packages/nsh/harness/Harness.tsx

```ts
import { MobileConnectionWelcomeFixture } from "./fixtures/mobile-connection-welcome";
  ["mobile-connection-welcome", MobileConnectionWelcomeFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileConnectionWelcomeFixture } from "./mobile-connection-welcome";
  ["mobile-connection-welcome", MobileConnectionWelcomeFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileConnectionWelcome.tsx": {
      "module": "src/ui/mobile-connection-welcome.tsx",
      "exports": {
        "MobileConnectionWelcome": "MobileConnectionWelcome"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile connection welcome | `apps/MobileConnectionWelcome.tsx` | `src/ui/mobile-connection-welcome.tsx` | The wrapper forwards the notice and connection callback to `mobile-connections-view` in welcome mode and mounts `mobile-account-sheets`. Connection forms, authentication, saved headers and account sheet state belong to those units. |
```

## Lifted props

None. The wrapper reads no hooks, contexts or stores.

## Needs from other units

- `mobile-connections-view` exports `MobileConnectionsView` and `MobileConnectionNotice`. Its welcome mode owns the first-run tiles, notice status, saved connections, loading and errors, the manual address and password forms, and firing `onConnected` after success.
- `mobile-account-sheets` exports `MobileAccountSheets` and owns the account keys and notification prompts, including their open and disabled states.

## Welcome interaction

In the empty desktop-browser fixture, Tab reaches the manual tile, a button named by its title and hint. React suppresses the focus outline. Enter or a tap opens the address sheet without putting focus in the URL field. Escape or the sheet's Close button dismisses it. The Connect button is disabled while the URL is empty.

`mobileReconnectForm.test.tsx` opens the manual address form through the welcome wrapper, then tests the real connection and persistence path. The welcome tests cover opening that form, Escape, and the disabled empty submission without calling `onConnected`. The saved header reaching the server unchanged, the unchanged secure storage after success and password cancellation, and header removal or relay-only edits in Instances require the connection and storage adapters. Those assertions are not covered by the welcome tests.
