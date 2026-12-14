# Onboarding

`Onboarding({ onConnected })` is the first-run screen of the NSH app on the native connection (`Data.status()`, `Data.discoverLocal()`, `Data.connect()`). `OnboardingHost` takes those three functions as `connection`, so `tests/app/onboarding.test.tsx` drives it with a fake.

## Behavior

- When a connection already exists (the status left `idle` or names a server), it calls `onConnected` once and shows nothing. `Data.connect` does nothing on a second call, so the onboarding never connects over an existing connection.
- Otherwise it shows nothing while it looks for the local server once. A found server is connected with its client token and `onConnected` follows: the screen stays hidden when discovery succeeds.
- When the connection was asked for and is down (a saved server that never answered; the app mounts onboarding for a down connection only before it ever opened), the recovery screen shows instead of an empty window: React's `remote-unreachable` recovery with the server's address, redacted by `redactSensitiveUrl`. Retry restarts the app, which connects again, as React's desktop Retry restarts. Use local forgets the saved connection and restarts, so the app looks for this Mac's server, as React's Use Local makes the local host the default and restarts. Use remote is absent (see *Not ported*). The chooser also turns into recovery when the connection fails while it shows.
- When nothing answers, the chooser shows. Its readiness check, polled every 2.5 s while the local tab shows and run by Check now, looks for the local server again and connects when it answers. A connection made elsewhere while the chooser shows (the status changes) also calls `onConnected`.

## Why the chooser and not OnboardingScreen

React reaches the chooser through `OnboardingScreen mode="first-launch"`, which renders `ChooserScreen` with `onCliAvailable` and `localAvailable` only. The chooser's lifted props (`checkCliAvailability` above all) are passed by the boot container, and the ported `OnboardingScreen` does not forward them, so this container mounts `ChooserScreen` itself, with the same two props plus the lifted ones. The other modes (`local-setup`, `recovery`) come from Electron's boot outcome, which NSH has no counterpart for.

## The chooser's real data

The administrator's pinned OpenCode path comes from `useEnterprisePolicyStore.opencodeBinary`, as in React, so a pinned path shows read-only without Browse and Apply. Apply on the web layout posts `/api/config/reload` through `runtimeFetch`, as React's chooser does outside the desktop shell; before any server answers there is nothing to reach, and the request fails as React's would with its server down.

## Why the readiness check looks for the OpenChamber server

React's check asks the local OpenChamber server's `/health` whether OpenCode runs, because in React the page is served by that server. The NSH app is a client of that server, so what it waits for is the server itself; `Data.discoverLocal()` reads its settings file and asks its `/health`, as the desktop app does.

## Not ported

- The Local Install / Connect Remote tabs and the remote form. React shows the chooser only on the desktop shell, so it always has them; this container leaves `isDesktopApp` unset, so the chooser draws its web layout. The form needs the desktop host functions of `@/lib/desktopHosts` (`desktopHostProbe`, `desktopHostsGet`, `desktopHostsSet`, `importDesktopHostPairing`), which are Electron IPC with no `openchamber-native` counterpart: without them Test says unreachable and Connect fails to save. The same gap removes Use remote from recovery.
- Browse in the advanced section needs a native file picker for `requestFileAccess`; on the web layout React disables it too.

## Unadmitted modules used

- `@/lib/desktopHosts` (`redactSensitiveUrl`)
- `@/lib/runtime-fetch` (`runtimeFetch`)
- `@/stores/useEnterprisePolicyStore` (`useEnterprisePolicyStore`)
