# settings-view registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SettingsViewFixture } from "./fixtures/settings-view";
  ["settings-view", SettingsViewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SettingsViewFixture } from "./settings-view";
  ["settings-view", SettingsViewFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/SettingsView.tsx": {
      "module": "src/ui/settings-view.tsx",
      "exports": {
        "SettingsView": "SettingsView"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-left",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_left from "./arrow-left.svg";
  "arrow-left": icon_arrow_left,
```

## packages/nsh/DOCUMENTATION.md

```md
| SettingsView | `components/views/SettingsView.tsx` → `src/ui/settings-view.tsx` | The host supplies settings availability, search registry results, machine target and history; the view owns navigation, search controls, and split stages. |
```

## Lifted props

- `pages`, `accountPageClosed`, `isVSCode`, and `isMobile` supply the metadata availability and device decisions produced by `getSettingsPageMeta`, `useSettingsRuntimeContext`, `useOpenChamberAccountStore`, and `useDeviceInfo`. Each page's icon name must be present in the native icon registry; MCP uses its own icon. `newSettingPages` and `acknowledgeNewSettingPage` carry the filtered badges from `newSettings`; `closeShortcut` is the formatted effective shortcut.
- `settingsSlug`, `setSettingsPage`, `jumpRequest`, and `consumeJumpRequest` carry `useUIStore` selection and jump state. The adapter for `consumeJumpRequest` clears the request and selects the target tab if needed. `runtimeKey` scopes scroll memory. `detailHistory` supplies a history snapshot and subscription when no platform back handler is registered.
- `getSearchResults` supplies `buildSettingsSearchResults` for the current query and runtime, subscribed to its availability inputs, including voice settings, trackers, and source control provider metadata. `prepareSearchTarget` owns search-time draft creation, replacement confirmation, and tab selection; its MCP options carry the `auto` protocol. It returns the exact anchor ID or null if the operation was cancelled. `revealSearchItem`, `openPluginAdd`, and `onFocusPageHeading` bridge to the mounted page's anchor, dialog, and focus targets. The adapter for `revealSearchItem` waits for the anchor if a destination mounts asynchronously.
- `target` is the active machine settings target. `onPageVisible` connects the settings directory and target availability to scoped loading. `renderSnippetDialog`, `renderPage`, and `renderSidebar` let the host mount the native unit with its lifted stores and callbacks.

## Needs from other units

The mounted Settings pages supply their store props through the host, register search anchors and focusable headings, and consume the shared settings availability and target selection. The native view imports the registered pages, including `plugins-page`, and uses the landed error boundary and native input.

The paired fixtures cover the viewport and split-stage branches, voice search availability changes, query and keyboard navigation, and the MCP search route. Host-level wiring for search actions other than MCP, machine selection and settings availability, and deep-link anchors still needs coverage with their integrated adapters.
