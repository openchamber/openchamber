# plugin-pane registration

## packages/nsh/harness/Harness.tsx

```tsx
import { PluginPaneFixture } from "./fixtures/plugin-pane";
```

```tsx
  ["plugin-pane", PluginPaneFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PluginPaneFixture } from "./plugin-pane";
```

```ts
  ["plugin-pane", PluginPaneFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/PluginPane.tsx": {
      "module": "src/ui/plugin-pane.tsx",
      "exports": {
        "PluginPane": "PluginPane"
      }
    },
```

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| PluginPane (`components/layout/PluginPane.tsx`) | `src/ui/plugin-pane.tsx` | The UI shell: nothing while the catalog loads, the loading and failed texts with Try again, the frame on the surface's background, and the dismiss and badge effects. The frame is NSH's `WebView` (`src`, or `html` for a relay document) instead of a sandboxed `<iframe>`: `incognito`, scripts on, `allowNavigation` the frame URL's own host or `[]` (`pluginPaneWebViewProps`, `src/ui/plugin-pane-host.ts`). Its host side comes in through the `frame` and `bridge` props or, when a caller passes neither, from the host the app registers with `setPluginPaneHost` (`src/app/guests`: the transport shim, `useGuestFrameUrl`, `answerGuestMessage` with React's effects). Popovers (`GuestPopover`, `GuestPopoverSheet`, `popoverHost`) are not ported and answer `UNSUPPORTED`. The WebView's `colorScheme` follows the window, not `currentTheme`. |
```

## Lifted props

- `guestActive?: boolean`: `isGuestActive(guest)` of `lib/guests/capabilities.ts`. Absent: the registered host's answer, or `true` without one.
- `frame?: PluginPaneFrame`: `{ src, srcDoc, status, retry }` of `useGuestFrameUrl`. Absent with `bridge` absent: the registered host's frame; without a host, the hook's first value, `{ src: "", status: "loading" }`, so a pane with its guest shows Loading.
- `bridge?: PluginPaneBridge`: the frame's transport. `injectedJavaScriptBeforeContentLoaded` is the shim, `attach(send)` gets the `WebView`'s `postMessage` (and `null` on unmount), `onLoad()` stands for the iframe's `onLoad`, `onMessage(data)` gets each string the page sent. The host parses, validates and answers; the shell only carries strings.

`useGuestsStore` and `useGuestBadgeStore` (admitted) are read as in React.

## Host contract (resolved)

The lead agreed the WebView guest host: the page gets a frozen fake `window.parent` speaking JSON envelopes through `window.nsh`, typed arrays travel tagged, transferred ports travel as ids with proxies, and string `message` events from NSH are re-dispatched with the fake parent as `source`. It is in: `src/host/guest-frame-shim.ts`, `src/host/guest-frame-channel.ts` and `src/app/guests` (its `DOCUMENTATION.md` lists what answers `UNSUPPORTED` and what differs from React).

## React tests

`PluginPane.{generate,itemSlot,openSurface,sessionUsage,shellStop,transport}.test.tsx` test the host side React builds into the component. In NSH that side runs packages/ui's own modules under `useHook`; `tests/host/guest-frame-shim.test.ts` holds the transport (bytes both ways, the fake parent as the only accepted source, receipts on transferred ports), `tests/app/guest-frame-message.test.ts` the refusal of unvalidated messages and the provider id, and `tests/ui/plugin-pane-host.test.ts` the web view's isolation props. The shell's own behaviour (states, Try again, dismissal) is asserted in `tests/ui/plugin-pane.test.tsx`.

## Needs from other units

- `guest-popover`, `guest-popover-sheet`: the popover overlay, once the host carries `openPopover`.
