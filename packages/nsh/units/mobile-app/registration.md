# mobile-app registration

### packages/nsh/harness/Harness.tsx

```tsx
import { MobileAppFixture } from "./fixtures/mobile-app";
  ["mobile-app", MobileAppFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileAppFixture } from "./mobile-app";
  ["mobile-app", MobileAppFixture],
```

### packages/nsh/ui-units.json

```json
    "apps/MobileApp.tsx": {
      "module": "src/ui/mobile-app.tsx",
      "exports": {
        "MobileApp": "MobileApp"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Mobile app | `apps/MobileApp.tsx` | `src/ui/mobile-app.tsx`: startup, recovery, chat, drawers, tablet panels and full-screen surfaces | Runtime boot, mobile connection ownership, extension frames and platform lifecycle are supplied by the host. |
```

## Lifted props

- `connection` carries the results of `isCapacitorMobileApp`, runtime endpoint availability, `useReachedCurrentServer`, `useFontsReady`, the recovery delay, `autoConnectLastInstance`, `getAutoConnectTargetLabel`, and last-session restore. The starting hosted default waits for fonts with no connection claim. Connection phase, route availability and isolated-space visibility read the admitted stores. Only the host connects, retries, changes account tokens or installs runtime auth.
- `layout` represents `useTabletLayout`. `leftPanel` and `rightPanel` carry the settled or animating values of `useIpadPanelSlide` and `useIpadSidebarResize`. The default is the phone layout. `onPanelVisibilityChange`, `onResize` and `setChatInsets` drive the host panel animation, native persistence and chat insets. The one-panel class restores the displaced panel after the other closes. Panel slots use logical order, while the host's insets remain physical.
- `guestPages`, `extensionTabs`, `sharedPagesShown`, `mobileSettingsPages`, `webUpdateAvailable` and `configUpdating` carry `useGuestPages`, `usePhoneGuestPanelModes`, `isSharedPagesSurfaceShown`, `MOBILE_SETTINGS_PAGES`, the update store's desktop/web check, and the config update snapshot. `host.renderGuestPage` is the result resolver for `LazyPluginPane`; it keeps the existing extension trust and page host.
- `host.connectNavigation` binds mobile back, Settings, checkout reveal, plan requests, file requests and deep links to the mounted shell. The host owns session lineage lookup, the request's runtime identity, file opening and platform listeners. `connectGestures` binds `useEdgeSwipe`'s platform-equivalent recognized edges, after resolving selection and child horizontal scrolling. `closeTopmostBackLayer`, `closeAllBackLayers` and `setHasBackLayer` bridge the back-layer store and router policy. `focusComposer` focuses the composer after received-page attachment.
- `compatibility` supplies the native compatibility gate operations. `host.onConnected`, `onCancelConnection`, `onActiveConnectionDeleted` and `onResume` carry the existing connection lifecycle actions, including explicit cancellation and suppression after deletion. Install per-runtime app services before mounting the ready state, and keep them during a same-runtime reconnect. This includes runtime API registration, sync, font/theme readiness, native lifecycle, notifications/widgets, catalog/enterprise effects, device wake lock, and transport selection.

## Needs from other units

- The mobile header, sessions, tabs and fullscreen units keep their React data and navigation contracts. Native iPad resize consumes the width and reports width changes; the shell does not pass React pointer handlers into NSH. Its port must support the accessible resize name on both sides.
- The already ported startup and configuration overlays come from `src/ui/startup-overlays.tsx`. The guest page's renderer belongs to the guest host; native startup does not supply a new extension frame or a runtime route.
- Chat, Settings, Plans, shared pages, the board, archive, usage, overview, scheduling, updates, account sheets, trust and isolated-space overlays keep the adapters for their respective units. `apis` stays the root's runtime API input.

## Controls and scope

- Header actions open sessions and workspace. Left and right recognized edge swipes mirror in RTL. Back tries the topmost shared layer, received page, plan, guest page, Settings stage, fullscreen surface, workspace preview, workspace and phone sessions in that order. The native parent session fallback only runs after those are exhausted.
- A native connection with a known endpoint offers Cancel after the recovery delay; hosted recovery presents an error without that action. Automatic connection names the saved machine when known. A warm reconnect retains the chat shell. A different runtime remounts the shell.
- Hosted and Capacitor mobile retain their React entry points. Desktop, web and VS Code retain their separate roots. Native Shell consumes the same navigation and connection outcomes without implementing credential, relay, notification, space enforcement or deep-link transport at the UI layer.
