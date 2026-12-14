# tracker-settings: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { TrackerSettingsFixture } from "./fixtures/tracker-settings";
```

```tsx
  ["tracker-settings", TrackerSettingsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { TrackerSettingsFixture } from "./tracker-settings";
```

```ts
  ["tracker-settings", TrackerSettingsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/integrations/TrackerSettings.tsx": {
      "module": "src/ui/tracker-settings.tsx",
      "exports": {
        "TrackerSettings": "TrackerSettings"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| tracker-settings | `components/sections/integrations/TrackerSettings.tsx` | `src/ui/tracker-settings.tsx` | The sign-in flows (browser sign-in with its 1.5 s poll and 3 min watch, token, OAuth client save, account switch, reconnect, disconnect) and every toast are ported as React has them. The tracker API comes from the admitted `getRegisteredRuntimeAPIs` unless `trackers` is given; the auth store, the extension icon URL and the desktop checks are lifted (below). The redirect copy uses NSH `Clipboard.writeText`, links NSH `openUrl`, timers the globals. Not ported: `type="password"` on the token and client secret fields (NSH's `Input` unit has no secure entry; see Needs), `autoComplete`/`spellCheck` (NSH inputs switch them off already), `loading="lazy"`/`referrerPolicy` on the avatar, `data-settings-item` (Settings search's DOM anchor). The fixture's cards start closed, as React's do. |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `trackerAuth` | `useTrackerAuthEntry(providerId)`, `useTrackerAuthStore` `refreshStatus` / `setStatus` / `getState().entries[providerId]` (`stores/useTrackerAuthStore.ts`) | no status, not checked; refresh resolves `null` |
| `extensionIconSrc` | `guestPackageIconSrc(guest.id, guest.icon, getRuntimeUrlResolver().authenticatedAsset)` (`lib/guests/icon.ts`, `lib/runtime-url.ts`) | the extension's named icon only |
| `isDesktopShell` | `isDesktopShell()` (`lib/desktop.ts`), which picks the `desktop` or `web` sign-in origin | `false` (`web`) |
| `onFocusWindow` | `focusDesktopWindow()` (`lib/desktop.ts`) after a browser sign-in completes | nothing |
| `trackers` | `getRegisteredRuntimeAPIs()?.trackers` (admitted) | the registered API |

## Needs from other units

- `integration-catalog-card`: its trigger carries `${testID}-trigger`, as the React fixture tags React's `CollapsibleTrigger`; `interactions.json` and the behavior test open each card through it.

- `input`: no secure (password) entry; the token and the client secret show as typed.
- Not written yet, used with React's names and props (`className`/`controlClassName` as `class`/`controlClass`, `aria-label` as `ariaLabel`): `integration-catalog-card` (plus `testID`), `guest-rail-icon` (`GuestIcon`), `settings-section` (`SettingsChipGroup`, `SettingsStackedField`), `tracker-project-mapping`, `tracker-session-comments`.

## Fix pass

- Extension states added on both sides, after React's own test: `tracker-ext-both` (OAuth and token, a user-entered server: the server field, the client fields and the redirect address), `tracker-ext-token` (token only on a known server: the token field and the create-token link) and `tracker-ext-service` (signed in by the extension: its hint).
- Every card starts closed in both fixtures (React's `IntegrationCatalogCard` is a collapsible); `interactions.json` opens each one, focuses and opens the first by keyboard, and presses Add account on the connected card.
