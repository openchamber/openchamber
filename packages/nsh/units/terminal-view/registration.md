# terminal-view registration

## packages/nsh/harness/Harness.tsx

```tsx
import { TerminalViewFixture } from "./fixtures/terminal-view";
import { terminalViewStates } from "../src/ui/terminal-view.states";
```

```tsx
  ["terminal-view", TerminalViewFixture],
  ...terminalViewStates.map(({ id }): [string, typeof TerminalViewFixture] => [id, TerminalViewFixture]),
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { TerminalViewFixture } from "./terminal-view";
import { terminalViewStates } from "../../../src/ui/terminal-view.states";
```

```ts
  ["terminal-view", TerminalViewFixture],
  ...terminalViewStates.map(({ id }): [string, typeof TerminalViewFixture] => [id, TerminalViewFixture]),
```

## packages/nsh/ui-units.json

```json
    "components/views/TerminalView.tsx": {
      "module": "src/ui/terminal-view.tsx",
      "exports": {
        "TerminalView": "TerminalView"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

The quick keys' arrows, the header's icons, and every `PROJECT_ACTION_ICONS` icon (tab icons), each in its sorted place; then `node tools/icons.mjs` (the SVG files are committed):

```json
  "android",
  "apple",
  "arrow-down",
  "arrow-go-back",
  "arrow-left",
  "arrow-right",
  "attachment-2",
  "box-3",
  "brush",
  "bug",
  "clipboard",
  "code",
  "computer",
  "delete-bin-2",
  "download-cloud-2",
  "flask",
  "hammer",
  "lock",
  "loop-left",
  "npmjs",
  "rocket",
  "shield-check",
  "smartphone",
  "sparkling-2",
  "speed-up",
  "terminal",
  "test-tube",
  "timer",
  "tools",
  "ubuntu",
  "upload-cloud-2",
  "windows",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`:

```ts
import icon_android from "./android.svg";
import icon_apple from "./apple.svg";
import icon_arrow_down from "./arrow-down.svg";
import icon_arrow_go_back from "./arrow-go-back.svg";
import icon_arrow_left from "./arrow-left.svg";
import icon_arrow_right from "./arrow-right.svg";
import icon_attachment_2 from "./attachment-2.svg";
import icon_box_3 from "./box-3.svg";
import icon_brush from "./brush.svg";
import icon_bug from "./bug.svg";
import icon_clipboard from "./clipboard.svg";
import icon_code from "./code.svg";
import icon_computer from "./computer.svg";
import icon_delete_bin_2 from "./delete-bin-2.svg";
import icon_download_cloud_2 from "./download-cloud-2.svg";
import icon_flask from "./flask.svg";
import icon_hammer from "./hammer.svg";
import icon_lock from "./lock.svg";
import icon_loop_left from "./loop-left.svg";
import icon_npmjs from "./npmjs.svg";
import icon_rocket from "./rocket.svg";
import icon_shield_check from "./shield-check.svg";
import icon_smartphone from "./smartphone.svg";
import icon_sparkling_2 from "./sparkling-2.svg";
import icon_speed_up from "./speed-up.svg";
import icon_terminal from "./terminal.svg";
import icon_test_tube from "./test-tube.svg";
import icon_timer from "./timer.svg";
import icon_tools from "./tools.svg";
import icon_ubuntu from "./ubuntu.svg";
import icon_upload_cloud_2 from "./upload-cloud-2.svg";
import icon_windows from "./windows.svg";
  "android": icon_android,
  "apple": icon_apple,
  "arrow-down": icon_arrow_down,
  "arrow-go-back": icon_arrow_go_back,
  "arrow-left": icon_arrow_left,
  "arrow-right": icon_arrow_right,
  "attachment-2": icon_attachment_2,
  "box-3": icon_box_3,
  "brush": icon_brush,
  "bug": icon_bug,
  "clipboard": icon_clipboard,
  "code": icon_code,
  "computer": icon_computer,
  "delete-bin-2": icon_delete_bin_2,
  "download-cloud-2": icon_download_cloud_2,
  "flask": icon_flask,
  "hammer": icon_hammer,
  "lock": icon_lock,
  "loop-left": icon_loop_left,
  "npmjs": icon_npmjs,
  "rocket": icon_rocket,
  "shield-check": icon_shield_check,
  "smartphone": icon_smartphone,
  "sparkling-2": icon_sparkling_2,
  "speed-up": icon_speed_up,
  "terminal": icon_terminal,
  "test-tube": icon_test_tube,
  "timer": icon_timer,
  "tools": icon_tools,
  "ubuntu": icon_ubuntu,
  "upload-cloud-2": icon_upload_cloud_2,
  "windows": icon_windows,
```

## packages/nsh/DOCUMENTATION.md

```md
| TerminalView | `components/views/TerminalView.tsx` | `src/ui/terminal-view.tsx`: the terminal panel's surface: the select-a-session and no-directory states (retry), space preparing, the tab header in the context panel toolbar (tabs with a spinner on running action tabs, restart, attach selection, copy selection, paste on touch input, open preview), the quick keys (Esc, Tab, Ctrl / Alt modifiers held for the next key, arrows, Enter; above the terminal on a desktop when enabled, below it on touch devices), one viewport per tab, the cannot-connect overlay with try again and the connection error bar with hard restart | The stream engine stays with the host: connecting, reconnecting, buffers, session creation, reconciliation with server sessions, appearance updates, preview URL scanning and probing, closing on exit and the close-tab shortcut target are the host's (the terminal store and runtime APIs are not in `shared-modules.json`); the unit receives the resulting state as `model` and calls `actions`. While a modifier is held, its keys are `keymap` bindings (React listens to `window` keydown). Right-clicking a tab opens React's menu (rename for a terminal tab, close, and inside a panel zone the moves to the other zones) from the unit; a host that passes `onTabContextMenu` opens its own instead. On a phone outside the tablet layout (window width and short side, as `useTabletLayout`) the tabs fold into the tabs sheet and the rename dialog is a bottom sheet; the touch quick keys scroll sideways in one row. Fitting the viewport after showing it and on keyboard settle is the viewport's. Font stack and terminal theme come in `viewport(tabId)`. Every state of `terminal-view.states.ts` is a registered alias read at 1280×800: the React fixture mounts the real `TerminalView` inside the providers React's app gives it (runtime APIs with a scripted terminal API, the theme system, a sync runtime) and drives it into the state through its stores and that API's stream; `onTabDragOut` (zone drag-out) is not passed |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `model?: TerminalViewModel` | `useTerminalStore` (directory state, tabs, active tab, hydration), `useSessionUIStore` (active session or draft), `useEffectiveDirectory` / `useDraftRemoteTarget` / `panelContentDirectory` (the terminal directory, space preparing), `useRuntimeAPIs().runtime.platform` (tabs off in VS Code), and the stream state React keeps in its own state (connection error, fatal, reconnect pending, unreachable, retrying, restarting) |
| `actions?: TerminalViewActions` | the store actions and runtime calls behind create, select, close, reorder, rename, restart, hard restart, retry, input, resize, attaching a selection to the composer (`useInlineCommentDraftStore.addDraft` with `readComposerDraftTarget`), and `useUIStore.openContextPreview` |
| `device?: { isTouchTerminal, hasTouchOnlyPointer, touchInput }` | `useDeviceInfo()` and `runtime.platform === "web"` |
| `inContextWindow?: boolean` | `isContextWindow()` (`lib/contextWindow/role`), for the moves in a tab's menu |
| `inPanelHeader?: boolean` | `useInContextPanelHeader()` (`components/layout/contextPanelHeaderSlotContext`) |
| `viewport?: (tabId) => Partial<TerminalViewportProps>` | the buffer chunks (`useTerminalStore.getBuffer`), the xterm theme (`convertThemeToXterm`), fonts (`useFontPreferences`, `CODE_FONT_OPTION_MAP`), font size (`useUIStore.terminalFontSize`) and the clipboard API given to each `TerminalViewport` |
| `onTabContextMenu?: (tabId, point) => void` (default the unit's own rename / close / move menu) | a host's own `renderTabContextMenu` |
| `formatModifier?: (modifier) => string` (default the modifier's name in capitals) | `formatShortcutForDisplay("ctrl" / "alt")` (`lib/shortcuts`) |

`showTerminalQuickKeysOnDesktop` comes from `useUIStore` through the state binding.

## Needs from other units

- `terminal-viewport` (not written yet): `TerminalViewport` with React's props and a `ref` callback that gives a controller (`focus`, `fit`, `getSelection`, `pasteClipboard`); its props type exported as `TerminalViewportProps`.
- `terminal-tabs-bar` (written on its own branch): `onTabContextMenu` and `device` as written there.
- `context-panel-header-slot` (not written yet): `ContextPanelHeaderToolbar` with children.
- `terminal-tab-rename-dialog` (not written yet): `TerminalTabRenameDialog` with `currentLabel`, `onRename`, `onClose`.

## State capture

Each state is its own read: the alias is the state id (`terminal-view-tabs`, ...), the base unit is `terminal-view-tabs`. The React fixture also takes the id from a `state` query or the hash, the native fixture from the `state` host parameter. The React fixture sets, per state, the session selection (`useSessionUIStore`), the terminal store's tabs for `/work/app` with ids `t1`–`t3`, `showTerminalQuickKeysOnDesktop`, the hosted surface (`mobile` for the touch states, so `useDeviceInfo` reports a phone with the tablet layout), `runtime.platform` (`vscode` for the single-terminal state), and a terminal API whose `connect` answers with a snapshot, a fatal `SOCKET` error (`error`: React's own `connectionFailed` text, the active tab left without a session) or a fifth reconnect attempt (`unreachable`). Both fixtures answer `reportPlatform` with the `platform:<os>` probe the snapshot test waits for. The tagger names the root, header, tab strip and its tabs, the header actions by their translated labels, the quick keys in React's order, the surface, each viewport, and the overlay and error bar.

## Host wiring (lifted from the terminal screen's host)

`src/app/terminal/terminal-host.tsx` imports no packages/ui module outside `shared-modules.json`. What React's `TerminalView` takes from these modules comes in as `TerminalScreenWiring` props of `TerminalScreenHost` and `TerminalScreen`; without them the screen does what React does when the module finds nothing (no preview URL, no close-tab target, no composer to attach to). The test build passes `src/testbuild/terminal-wiring.ts`, which imports them; `tools/shared-ts/check-imports.ts` still rejects that file until each module is admitted. The last sweep (`units/shared-ts/report.md`) reclassified every one of them:

| Prop | Module | For | Sweep verdict |
|---|---|---|---|
| `terminalPreview.extractProxiedPorts`, `.extractPreviewUrl`, `.isPreviewUrlAvailable` | `lib/terminalPreview.ts` | scanning the stream for an announced dev server and probing it, which shows the header's Open preview | 24 cases run the same in QuickJS; rejected by the no-DOM type check (`window` in `isTerminalPreviewUrlAvailable`) |
| `terminalPreview.extractPreviewUrl` | `lib/browser/devTunnel.ts` | `reachesDevServersThroughTunnel`, whether named addresses count | its graph imports `@capacitor/core` |
| `attachTerminalSelection` | `stores/useInlineCommentDraftStore.ts` | the context draft (`addDraft`, source `terminal`) | 31 cases run the same; rejected by the no-DOM type check (`globalThis` index) |
| `attachTerminalSelection` | `hooks/useComposerAddress.ts` | `readComposerDraftTarget`, the composer the selection goes to | its graph imports Capacitor plugins, `@opencode/client`, `heic2any`, `react/jsx-dev-runtime`, `sonner` |
| `attachTerminalSelection` | `components/chat/composer/editor/dom.ts` | `focusChatInput` after attaching | its only test needs `happy-dom` |
| `registerCloseTabTarget` | `lib/closeTabTarget.ts` | the close-tab shortcut closes the active terminal tab while it is shown | its only test needs `happy-dom` |

Admitting them needs packages/ui narrowings first (the pure parts of `terminalPreview` and `useInlineCommentDraftStore` without their browser reads, `devTunnel` without Capacitor, `readComposerDraftTarget` out of the hook module) and new cases for the two whose tests need `happy-dom`; then the wiring moves into the app root and its imports pass.
