# notification-settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { NotificationSettingsFixture } from "./fixtures/notification-settings";
```

```tsx
  ["notification-settings", NotificationSettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { NotificationSettingsFixture } from "./notification-settings";
```

```ts
  ["notification-settings", NotificationSettingsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/NotificationSettings.tsx": {
      "module": "src/ui/notification-settings.tsx",
      "exports": {
        "NotificationSettings": "NotificationSettings"
      }
    },
```

## packages/nsh/src/ui/icons/names.json, packages/nsh/src/ui/icons/index.ts

None.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| NotificationSettings | `packages/ui/src/components/sections/openchamber/NotificationSettings.tsx` | `src/ui/notification-settings.tsx` | The browser's Web Push flow (service worker registration and activation, `PushManager` subscription, the VAPID key, `getClientPlatform`, the timeouts and the error summary) is DOM-only and is the `browserPush` prop; the unit keeps React's toasts per outcome. `Notification.permission` and `requestPermission` are props. The runtime (`isDesktopShell`, `isVSCodeRuntime`, Capacitor) is one `runtime` prop. The template defaults are `template(key)`, React's `t(key)` without parameters, so `{project_name}` stays as written. `SettingsTwoColumn`'s `md:` grid is not ported (one column). `console.error` on failures is not ported. The component returns several sections, as React's fragment; the fixtures wrap them in a view with the state's test id. The module has no React tests of its own. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `runtime` | `isDesktopShell()`, `isVSCodeRuntime()` (`lib/desktop.ts`, not admitted), `window.Capacitor` | `"browser"`, as React in a browser |
| `notificationPermission`, `requestNotificationPermission` | `Notification.permission`, `Notification.requestPermission()` (DOM) | `"default"`; asking leaves it |
| `browserPush` | the service worker and `PushManager` flow, `getRegisteredRuntimeAPIs().push` and `getClientPlatform()` (`lib/platform.ts`, not admitted) | push unsupported |
| `pushLocalOnly` | `usePushDeliveryLocalOnly(isNativeApp)` (`hooks/usePushDeliveryLocalOnly.ts`, not admitted); its hint keys are mapped in the unit | `null` |
| `jevBlocked` | `useJevBlockedByEnterprise()` (`stores/useEnterprisePolicyStore.ts`, not admitted) | `false` |
| `waitingBlinkClass` | `useWaitingBlink(pushBusy)` (`hooks/useDurationTicker.ts`, not admitted) | no blink while subscribing |

## Fixture

`useUIStore` is global and React reads the runtime and `Notification` from the page, so every frame shows the browser with notifications on and allowed (the React fixture sets `Notification.permission` to `granted`): delivery, events, push and the six templates, at 720 pt, 360 pt and right to left.

## Needs from other units

- `settings-section`: `SettingsSection` (`title`, `description` as a node, `settingsItem`, `testID`), `SettingsTwoColumn` (`class`), `SettingsCheckboxRow` (React's props and `testID`), `SettingsNewBadge`, `SettingsGroupTitle` (`class`), `SETTINGS_OPTION_STACK_CLASS`.
- `jev-access-note`: `JevAccessNote`.
