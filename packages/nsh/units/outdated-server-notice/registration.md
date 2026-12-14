# Outdated server notice

## `packages/nsh/harness/Harness.tsx`

```tsx
import { OutdatedServerNoticeFixture } from "./fixtures/outdated-server-notice";
  ["outdated-server-notice", OutdatedServerNoticeFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { OutdatedServerNoticeFixture } from "./outdated-server-notice";
  ["outdated-server-notice", OutdatedServerNoticeFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/update/OutdatedServerNotice.tsx": {
      "module": "src/ui/outdated-server-notice.tsx",
      "exports": {
        "OutdatedServerNotice": "OutdatedServerNotice"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "download",
  "loader",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_download from "./download.svg";
import icon_loader from "./loader.svg";
  "download": icon_download,
  "loader": icon_loader,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Outdated server notice | `packages/ui/src/components/update/OutdatedServerNotice.tsx` | `src/ui/outdated-server-notice.tsx` | The caller supplies the connected server's update check and the web update actions and status. The shared native `UpdateDialog` owns the modal. |
```

## Lifted props

- `checkConnectedServerForUpdates(signal)` replaces the action from `@/stores/useUpdateStore`. The caller checks the connected server with its existing transport and returns the `UpdateInfo` result or rejects with the original error. When no action is supplied, the notice shows the empty-result message and default manual command after a press. The `UpdateInfo` type import from `@/lib/desktop` is erased at build time.
- `webUpdate` forwards the runtime actions and their results to the landed `UpdateDialog`. `onWebUpdate`, `webState`, `error`, `unwritableDirectory` and `stillRunningVersion` stand for `@/lib/web-update` and the React `UpdateDialog` state derived from it. `onOpenExternal` and `onCopyCommand` stand for `@/lib/url` and `@/lib/clipboard`. Without a runtime adapter the available offer uses the dialog's idle presentation; native install, link and clipboard actions require the adapter.

## Needs from other units

The existing `UpdateDialog` uses a cloud icon in the title and no download icon in the primary action. It also owns the dialog's spacing, initial focus and close button; those remain the landed native behavior. See `packages/nsh/units/primitives-c.md` for its prior layout comparison.

## Fixtures and controls

The fixtures use the Ukrainian catalog. The RTL frame uses an available update blocked by its service manager and displays the supplied command left to right. The React fixture feeds the real connected-update request and starts completed or pending checks by pressing the notice's button. NSH seeds those states with `initialOffer`. The available modal is reached through an interaction so it does not block the other fixture controls at startup.

The "Update Server" button enters the Tab order when enabled and uses React's hover overlay for keyboard-visible focus. Enter, Space, and a pointer or touch press run the same check. While the request is pending, "Checking the server..." is disabled and leaves the Tab order.

React initially focuses the "Update Available" dialog itself. Escape or activating its "Close" button dismisses the offer and returns to the notice. The "Update Now" button invokes the install action on Enter, Space, or a press. While installing, the update action is disabled and Escape and Close do not dismiss the dialog. The "GitHub" link opens the offered release on Enter or a press. The shared `UpdateDialog` owns these controls in NSH and forwards install and link actions to the runtime adapter.

There are no React tests for `OutdatedServerNotice` beside its source.
