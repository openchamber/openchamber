# Mobile app update toast

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileAppUpdateToastFixture } from "./fixtures/mobile-app-update-toast";
  ["mobile-app-update-toast", MobileAppUpdateToastFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MobileAppUpdateToastFixture } from "./mobile-app-update-toast";
  ["mobile-app-update-toast", MobileAppUpdateToastFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/update/MobileAppUpdateToast.tsx": {
      "module": "src/ui/mobile-app-update-toast.tsx",
      "exports": {
        "MobileAppUpdateToast": "MobileAppUpdateToast"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "download",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_download from "./download.svg";
  "download": icon_download,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Mobile app update toast | `packages/ui/src/components/update/MobileAppUpdateToast.tsx` | `src/ui/mobile-app-update-toast.tsx` | Update store and Android platform come from the mobile host, which also opens the download URL. The shared Toaster supplies the banner; its current icon, swipe direction, Escape behavior and keyboard order differ from React. This React module has no tests of its own. |
```

## Lifted props

| Prop | React source | Absent behavior |
|---|---|---|
| `clientPlatform` | `@/lib/platform`, `getClientPlatform()` | No Android announcement. |
| `available`, `runtimeType`, `version`, `downloadUrl` | `@/stores/useUpdateStore`, `available`, `runtimeType`, `info?.version`, `info?.downloadUrl` | No announcement. |
| `openExternalUrl` | `@/lib/url`, `openExternalUrl()` | The action closes the banner without launching a browser. The host supplies the validated HTTP/HTTPS opener. |

The unit uses the admitted `@/stores/utils/safeStorage` for the dismissed version.

## Needs from other units

- `toast.ts` and `sonner.tsx`: accept a custom per-toast icon and use the registered `download` glyph at the existing banner icon size. The current `info` glyph is the shared fallback.
- `sonner.tsx`: derive swipe direction from banner position. React's top-center banner swipes up; the native shared Toaster currently swipes right. React's Escape collapses the stack without dismissing the banner. The native shared Toaster dismisses it. React tabs to Close, then Download; the shared native order is Download, then Close.
- `mobile-toaster`: the mobile shell hosts the banner stack at the top safe-area inset. The fixture uses the landed Toaster with the inset resolved to 16 px and adjusts its offset for the narrow case to fit the test viewport.

## Fixture states

The announcement has one global ID. Both fixtures mount one real announcement at a time. The base case is the initial capture; the fixture controls and `interactions.json` reach the remaining states. The headless tests also open each state directly.

The shared toast manager calls `onDismiss` after the exit animation. The unit records the dismissal when the entry starts exiting, while the store still describes the version the user closed. The callback is idempotent and skips recording the Download action.
