# notification-channel-card registration

## packages/nsh/harness/Harness.tsx

```tsx
import { NotificationChannelCardFixture } from "./fixtures/notification-channel-card";
```

```tsx
  ["notification-channel-card", NotificationChannelCardFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { NotificationChannelCardFixture } from "./notification-channel-card";
```

```ts
  ["notification-channel-card", NotificationChannelCardFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/integrations/NotificationChannelCard.tsx": {
      "module": "src/ui/notification-channel-card.tsx",
      "exports": {
        "NotificationChannelCard": "NotificationChannelCard"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Notification channel card | `sections/integrations/NotificationChannelCard.tsx` | `src/ui/notification-channel-card.tsx`: the catalog card with the channel's status (not connected, the account's name, needs attention), the account line, the invalid and moved hints, the server, username and token fields, the token page link once the origin is known, the scopes, Disconnect, Connect or Connect again with a spinner while busy, the save state and toasts, late replies dropped after unmount or a runtime switch; `NotificationChannelCard.test.tsx` ported | The token field is not masked (the landed `Input` has no password mode); `autoComplete` and `spellCheck`. The card is closed by its own state, so the open states are interactions |
```

## Lifted props

- `connectNotificationChannel?` and `disconnectNotificationChannel?` stand for `lib/notifications/channels`. Absent, connecting answers `CHANNEL_UNAVAILABLE` and disconnecting fails, with React's toasts.
- `authenticatedAsset?` stands for `lib/runtime-url` (`getRuntimeUrlResolver().authenticatedAsset`), passed to `guestPackageIconSrc` (`@/lib/guests/icon`, admitted). Absent, the guest's packaged icon is not resolved and the named icon shows.
- `openExternalUrl?` stands for `lib/url`. Absent, NSH's `openUrl`.

## Needs from other units

- `integration-catalog-card`: `IntegrationCatalogCard` and `IntegrationCatalogStatusTone` with React's props plus `testID`; its trigger takes the test id `<testID>-trigger` (the React fixture tags `button[aria-expanded]` so).
- `guest-rail-icon`: `GuestIcon` (`icon`, `iconSrc`, `class`).
- `settings-section`: `SettingsStackedField` (`label`, `info`, `controlClass`, `testID`, children).
- `input`: a password mode for the token.
