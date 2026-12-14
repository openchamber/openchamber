# Mobile notifications ask

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileNotificationsAskFixture, mobileNotificationsAskFixtures } from "./fixtures/mobile-notifications-ask";
  ["mobile-notifications-ask", MobileNotificationsAskFixture],
  ...mobileNotificationsAskFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { MobileNotificationsAskFixture, mobileNotificationsAskFixtures } from "./mobile-notifications-ask";
  ["mobile-notifications-ask", MobileNotificationsAskFixture],
  ...mobileNotificationsAskFixtures,
```

## packages/nsh/ui-units.json

```json
    "apps/MobileNotificationsAsk.tsx": {
      "module": "src/ui/mobile-notifications-ask.tsx",
      "exports": {
        "MobileNotificationsAsk": "MobileNotificationsAsk"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Mobile notifications ask | `packages/ui/src/apps/MobileNotificationsAsk.tsx` | `src/ui/mobile-notifications-ask.tsx` | The host supplies the prompt state, permission request, and decline persistence. The ported sheet owns modal presentation and dismissal. |
```

## Lifted props

All four come from `@/lib/account/phoneNotifications`.

| Prop | React source | Default |
|---|---|---|
| `ask` | `useNotificationsAsk()` | `null`, so the sheet starts closed. |
| `setNotificationsAsk` | `setNotificationsAsk()` | No store write. The caller owns the prompt state. |
| `declinePhoneNotificationsAsk` | `declinePhoneNotificationsAsk()` | No persistence write. |
| `turnOnPhoneNotifications` | `turnOnPhoneNotifications()` | `"error"`, the result when React's permission plugin is unavailable. |

## Fixtures

Each state is a fixture alias of the same name because the permission store and modal layer show one sheet at a time. Use the viewport widths in the states file: 320 px for the German narrow frame and 390 px for the Arabic RTL frame. The busy state is captured by pressing Turn on in `mobile-notifications-ask-pending`, which leaves the permission request pending. The React fixture sets the real ask store and supplies permission outcomes through the Capacitor bridge. There are no colocated React tests for this component.
