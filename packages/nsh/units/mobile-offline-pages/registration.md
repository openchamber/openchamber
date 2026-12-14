# Mobile offline pages

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileDisconnectedHomeFixture } from "./fixtures/mobile-offline-pages";
["mobile-offline-pages", MobileDisconnectedHomeFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MobileDisconnectedHomeFixture } from "./mobile-offline-pages";
["mobile-offline-pages", MobileDisconnectedHomeFixture],
```

## `packages/nsh/ui-units.json`

```json
"apps/MobileOfflinePages.tsx": {
  "module": "src/ui/mobile-offline-pages.tsx",
  "exports": {
    "MobileDisconnectedHome": "MobileDisconnectedHome"
  }
},
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Mobile offline pages | `apps/MobileOfflinePages.tsx` | `src/ui/mobile-offline-pages.tsx` | The phone owner supplies offline link registration and cached page state. |
```

## Lifted props

- `registerOfflinePagesLink` stands for `useOfflinePagesLink`: the host registers the handler only while phone accounts are enabled, delivers queued links on registration, and returns a cleanup. No link opens by default.
- `pages` stands for `usePhonePagesList`: the owner supplies the phone-cache snapshot and updates it after local changes. The panel renders nothing for a pending or empty snapshot.
- `welcomeProps` and `pageProps` provide the native child units their owner state. The original connection notice and callback are forwarded; offline documents always disable Add to chat.
- `initialOpenPage` is optional and defaults to a closed detail, as in React. The native detail fixture uses it to start with the document selected; the React fixture opens the real row.

The surface and row test IDs are passed to the mapped `MobileFullscreenSurface` and `ReceivedPageRow`; the surface supplies `${testID}-close`. The native surface owns focus and Escape dispatch. `MobileOfflinePages` is private in React; only `MobileDisconnectedHome` is registered. No React test mounts this module directly. The link-parser test remains owned by `deepLinks.ts`; the fixture drives the parsed route through the real offline link handler.
