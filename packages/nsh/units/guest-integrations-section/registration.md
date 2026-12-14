# guest-integrations-section: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { GuestIntegrationsSectionFixture } from "./fixtures/guest-integrations-section";
```

```tsx
  ["guest-integrations-section", GuestIntegrationsSectionFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { GuestIntegrationsSectionFixture } from "./guest-integrations-section";
```

```ts
  ["guest-integrations-section", GuestIntegrationsSectionFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/integrations/GuestIntegrationsSection.tsx": {
      "module": "src/ui/guest-integrations-section.tsx",
      "exports": {
        "GuestIntegrationCard": "GuestIntegrationCard",
        "GuestIntegrationsSection": "GuestIntegrationsSection"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| guest-integrations-section | `components/sections/integrations/GuestIntegrationsSection.tsx` | `src/ui/guest-integrations-section.tsx` | Guests and the runtime key are the admitted guests store; a guest is listed when it is not bundled, has an integration, is enabled and approved (`isGuestApproved` from `@openchamber/sdk`, React's `isGuestActive`). Extension trackers use the admitted `extensionTrackerGuest`; save states go through the admitted `reportSettingsSaveState`. The OAuth store and requests, the channel and catalog loaders, the tracker list and host actions are lifted (below). Connect waits for the authorization with an NSH interval until `watchMs` passes; the copied label clears after 1.5 s. A card's `testID` is `<section testID>-<guest id>`. Not ported: `type="password"` on the client secret, the token and secret settings (NSH `Input` has no secure entry), `readOnly` on the redirect URI (it is an input without `onChange`), `autoComplete`/`spellCheck`. |
```

## Lifted props

| Prop | On | Stands for (packages/ui module) | Absent |
|---|---|---|---|
| `oauth.status`, `oauth.setStatus`, `oauth.refresh` | both | `useGuestOauthStore` `byId[guestId]`, `setStatus`, `refresh` (`lib/guests/oauth-store.ts`) | no status; refresh resolves `null` |
| `oauth.saveClient`, `saveToken`, `saveSettings`, `start`, `disconnect`, `completed`, `pollMs`, `watchMs` | both | `saveGuestOauthClient`, `saveGuestAccessToken`, `saveGuestSettings`, `startGuestOauth`, `disconnectGuestOauth`, `guestAuthorizationCompleted`, `AUTHORIZATION_POLL_MS`, `AUTHORIZATION_WATCH_MS` (`lib/guests/oauth.ts`) | every request fails (`null`); 1.5 s poll, 3 min watch |
| `host.runtimeKey` | both | `getRuntimeKey` (`lib/runtime-switch.ts`) | one runtime, never switches |
| `host.iconSrcOf` | both | `guestPackageIconSrc(guest.id, guest.icon, getRuntimeUrlResolver().authenticatedAsset)` (`lib/guests/icon.ts`, `lib/runtime-url.ts`) | the named icon only |
| `host.isDesktopShell`, `host.onFocusWindow` | both | `isDesktopShell()`, `focusDesktopWindow()` (`lib/desktop.ts`) | no window focus |
| `host.openExternalUrl` | both | `openExternalUrl` (`lib/url.ts`) | the authorization page is not opened |
| `host.copyText` | both | `copyTextToClipboard` (`lib/clipboard.ts`) | copy does nothing |
| `isVSCodeRuntime` | section | `isVSCodeRuntime()` (`lib/desktop.ts`) | `false` |
| `loadGuestCatalog` | section | `loadGuestCatalog` (`lib/guests/load-catalog.ts`) | not loaded here |
| `loadNotificationChannels` | section | `loadNotificationChannels` (`lib/notifications/channels.ts`) | no channels |
| `trackerDescriptors` | section | `useTrackerDescriptors()` (`lib/trackers/registry.ts`) | no extension trackers |

## Needs from other units

- Not written yet, used with React's names and props (`className`/`controlClassName`/`contentClassName` as `class`/`controlClass`/`contentClass`): `guest-rail-icon` (`GuestIcon`), `settings-section` (`SettingsSection`, `SettingsStackedField`), `integration-catalog-card` (`IntegrationCatalogCard`, plus `testID`), `notification-channel-card` (`NotificationChannelCard`), `tracker-settings` (`TrackerSettings`; written on its own branch, its lifted props are not passed here).
