# Settings shell and OpenChamber pages

`SettingsApp` mounts `SettingsWindow` and feeds `SettingsView` what packages/ui's `SettingsView` computes itself. `settings-context.tsx` holds that wiring; `../settings-pages/openchamber/` holds the data each OpenChamber page (`OpenChamberPage`'s `childSettings`) reads in React.

## What the shell wires

| Part | Source in packages/ui |
|---|---|
| Navigation rows, groups, split pages, unavailable state | `lib/settings/metadata` with `isAvailable` against `useSettingsRuntimeContext` |
| Search results, draft preparation, tab jumps | `lib/settings/search` (`buildSettingsSearchResults`, tracker and source control items), the agents, commands, MCP, snippets and skills stores, `chatSettingsTabs`, `themeVariantTab`, `projectSettingsTabs` |
| Reveal and highlight of a found setting | `src/ui/settings-anchors.ts`: every settings section, field and checkbox row registers under its `settingsItem`, as React's `data-settings-item`; `findSettingsSearchAnchor`'s notification fallback is kept. Two shown settings can share an id (`providers.models` on a machine's custom provider): the upper one is revealed and lit, as React's `querySelector` finds it. A place that is not a section or field uses `SettingsAnchorView` |
| New badges | `lib/settings/newSettings` |
| Anchor availability (`SettingsAnchorGate`, `SettingsNewBadge`) | `isSettingsAnchorAvailable` and `isNewSetting`, provided around every page and page sidebar |
| Account fallback | `useOpenChamberAccountStore` |
| Machine picker, target gate, store loads per target | `lib/settings/machine-target`, `hooks/useMachines`, `hooks/useMachineSettingsSupport`, `lib/locations/nodes-api` |

The desktop app is the NSH app on macOS, Windows and Linux: `useSettingsRuntimeContext` runs with `isDesktop` true there and false in the browser, where search offers the web's own settings and leaves out the desktop's. The OpenChamber pages draw the `desktop-local` surface when the runtime is the local server (`desktop-remote` otherwise).

## Values, other clients and the address

- **Other clients.** `state/settings-bridge.ts` runs React's `followSettingsFile` (`@/lib/settingsFileSync`): a `settings-changed` event from another client, or a stream that opened again, reads the settings and applies them to the stores and the theme. The app's own writes carry its client id and are skipped. On the web `SessionAuthGate` does the first read; elsewhere the bridge does.
- **Theme.** `state/theme-bridge.ts` follows React's `ThemeSystemContext`. `ConnectedApp` starts it before the sign-in screen. Chosen custom themes are cached per server, so a start without the theme list still draws them. A synced choice whose file has not arrived keeps the current theme until it does. React also listens for theme changes in this browser's storage from another tab; NSH keeps its storage in memory per tab and gets that change from the server.
- **Address.** Open Settings is `?settings=<page>` in the browser, so a reload opens the same page and Back walks the pages (`app/web-settings-route.ts`). NSH adds a history entry of its own for the open window, so the first page is written into that entry. Writing it earlier, when the store opens, leaves an entry behind the window that reopens Settings on Back. The window opens one turn after the address is written: in the same turn the engine would write it into the window's entry. Settings opened from the address therefore sit above an entry React does not have, and a browser Back that closes them goes one entry further, to the page before the reload. The phone layout opens the page the address names and then drops it from the address, as React's does.
- **A Settings chunk that does not load** closes Settings again and shows "Part of OpenChamber didn't load", as React does.

## What the web's Appearance page changes around the app

The NSH player runs in a same-origin frame, so these reach the page around it through `appPage()` (`src/host/page.ts`).

- **Install name and orientation** (`openchamber/web-install.ts`) are saved on the server and put into the page's manifest link, so an install without a reload gets them. The saved name arrives after the page opens. A name already typed or applied stays, and leaving the field saves only a name the person edited; React lets the late answer replace it.
- **Install app name** shows in a browser tab only. `matchMedia("(display-mode: ...)")` asks the page, not the frame.
- **Mobile keyboard behavior** (`app/mobile-keyboard-mode.ts`) edits only its own part of the page's viewport tag, from the start of the app.

A language saved by another client reaches the shared store first; `app/profile-locale.ts` carries it to the screen on the web.

## When a page is built again

`SettingsView` builds a page once per opening: again only for another slug, another machine area or a change in the page's availability. `SettingsApp` hands over its props as one computed object, so `renderPage`, `renderSidebar` and `renderMachineTarget` are new functions after every shell change; the view calls them untracked. `mobile` and `showing` are `computed` for the same reason: every prop reports a change when any field of that object changes, and the page sits inside conditions on both. A page that rebuilt with them would lose what is typed in it, and would miss a one-time request it took on opening, such as "Set up access" opening Classification providers.

The machine target takes the page as a function and builds it inside its providers, so the page reads the machine's credential lock (`MachineCredentialLock`); a page built before it would see the default, unlocked. It is built again for another runtime or directory, as React's key does, and not when the machine's status is read again.

## Not wired

- The checkout selector inside the machine target's "checkout unavailable" state (`SettingsProjectSelector` needs its project choices).

- Exporting an imported theme outside the browser. On the web `openchamber/appearance.tsx` passes `exportTheme`, which downloads the `.octheme`. The theme list shows its download button only then: NSH's JS has no save dialog (`Picker` opens files only; nsh-core's `pick_save_path` is not exposed to JS). Import, the catalog, drop and delete are wired: `state/theme-bridge.ts` posts to the server, resolves an imported theme's tokens at run time (`state/theme-tokens.ts`) and reloads the custom list when the native host reports `themes-changed` or a ready event stream (`Workspace.themeRevision`).

## Why shortcut capture releases the app's key bindings

NSH matches `keymap` bindings before delivering `captureKeys` events. While Find by key or the Edit recorder has focus, the shortcut bridge releases its registered chords and any armed sequence, and Settings gives up its Escape binding. Blur, close and unmount release the capture so those bindings come back.

In a browser `platform.os` is `web` on every system. The recorders therefore ask React's `isMacOS()` there, so Command on a Mac is recorded as `mod`, the way the bindings are stored.

## Layout

### Why the selected page owns its error boundary

The NSH error boundary mounts its children once. Key the page and its split sidebar on the selected slug so a page switch replaces their content and clears any error left by the previous page.

### Why the page is an `@container` and not a width signal

React's `SettingsPageLayout` scroller is `@container`, and the page's `@xl:` and `@3xl:` classes (the theme list's columns, the card grids, "Browse themes"' label) answer to it. NSH resolves those variants against the nearest `@container` ancestor and drops them without one, so the layout's scroll content carries the class. A unit inside a page uses React's container classes as they are.

`SettingsTwoColumn` and `SettingsFieldRow` use React's `@3xl:` and `@xl:` classes too; the runtime re-applies them when the page is resized. Their unit states give each fixed-width frame `@container` so the classes have a container there as well. Measuring their own width instead put a two-column block of a 744-wide page into one column.

### Why a page's children sit in a view of their own

React drops the first section's top padding with `first:pt-0` and the page's `[&>section:first-of-type]:pt-0`. NSH has `first:` only, and the screen-reader heading and the save status come before the sections, so the page wraps its children and the first section in it is a first child. On a page whose sections follow a search field or tabs, the sections have a view of their own for the same reason. A wrapper React does not have, around one section in the middle of a page, removes that section's gap: give the section the test id instead.

### Why a wrapper around the page layout fills the viewport

`SettingsPageLayout` fills its parent. A width-only wrapper can leave the scroller at zero height even after the sections mount. Keep the layout at the page root or give its wrapper `h-full min-h-0`.

## Native functions the desktop pages need

| Function | Arguments | Returns | Used by |
|---|---|---|---|
| `getMinimizeToTray` / `setMinimizeToTray` | `enabled: boolean` (set) | `{ supported: boolean; enabled: boolean } \| null` | General, Desktop app |
| `getKeepAwake` / `setKeepAwake` | `enabled: boolean` (set) | `{ supported: boolean; enabled: boolean } \| null` | General, Desktop app |
| `getMiniChatGlobalShortcut` / `setMiniChatGlobalShortcut` | `combo: string \| null` (set) | `{ supported: boolean; combo: string \| null; active: boolean; error?: "unsupported-combo" } \| null` | General, Quick access |
| Quake mode (`useDesktopQuakeMode`) | `enabled`, `combo`, `heightFraction` | `DesktopQuakeState` | General, Quick access |
| `getDesktopLanAddress` | none | `string \| null` (the machine's LAN address) | General, Network |
| `requestFileAccess` (open dialog returning an absolute path) | `{ title, filters }` | `{ success: boolean; path?: string }` | General, OpenCode CLI binary; Tunnel config path |
| Desktop server service (`useDesktopServerService`) | none | `DesktopServerServiceStatus` | General, Desktop app |
| Mac menu bar honoured at start | `desktopMacMenuBarEnabled` from settings | none | General, Desktop app |
| Audio playback of a fetched clip | URL and body of `/api/tts/speak`, `/api/tts/say/speak` | play, stop, ended | Voice previews |
| System speech voices (`speechSynthesis.getVoices`) | none | `Array<{ name: string; lang: string }>` | Voice, browser provider |

Launch at login and restart use NSH's `Application.launchAtLogin`, `setLaunchAtLogin` and `restart`.
The Linux native frame comes from the local `settings.json` at startup, as described in [App shell](../shell/DOCUMENTATION.md#where-linux-reads-its-frame-setting).

## Unadmitted modules used

The test build imports these packages/ui modules through `@/` as React does; each waits for the admission sweep (`tools/shared-ts`).

- `components/sections/classification/classifierSources.ts`
- `components/sections/openchamber/chatSettingsTabs.ts`
- `components/sections/openchamber/desktopRestartDrafts.ts`
- `components/sections/openchamber/themeVariantTab.ts`
- `components/sections/projects/projectSettingsTabs.ts`
- `hooks/useCallableModelProviders.ts`
- `hooks/useChatsRoot.ts`
- `hooks/useCustomServerVoices.ts`
- `hooks/useKeyProviders.ts`
- `hooks/useMachineSettingsSupport.ts`
- `hooks/useMachines.ts`
- `hooks/useManagedByText.ts`
- `hooks/useOutboundProxySetting.ts`
- `hooks/usePushDeliveryLocalOnly.ts`
- `hooks/useSessionAutoCleanup.ts`
- `hooks/useSettingsDirectory.ts`
- `hooks/useSettingsRuntimeContext.ts`
- `hooks/useSharedOpenCodeService.ts`
- `lib/desktop.ts`
- `lib/directoryShowHidden.ts`
- `lib/environmentApi.ts`
- `lib/guests/load-catalog.ts`
- `lib/locations/location.ts`
- `lib/locations/nodes-api.ts`
- `lib/restartOpenCode.ts`
- `lib/runtime-fetch.ts`
- `lib/settings/machine-target.ts`
- `lib/settings/metadata.ts`
- `lib/settings/newSettings.ts`
- `lib/settings/search.ts`
- `lib/sharedOpenCodeService.ts`
- `lib/shortcuts/bindings.ts`
- `lib/shortcuts/schema.ts`
- `lib/source-control/providers/registry.ts`
- `lib/trackers/registry.ts`
- `lib/voice/keyProviders.ts`
- `lib/voice/speechServerKey.ts`
- `stores/messageQueueStore.ts`
- `stores/useAgentMemoryStore.ts`
- `stores/useAgentsStore.ts`
- `stores/useCommandsStore.ts`
- `stores/useEnterprisePolicyStore.ts`
- `stores/useInputHistoryStore.ts`
- `stores/useMcpConfigStore.ts`
- `stores/useOpenChamberAccountStore.ts`
- `stores/useRoutingStore.ts`
- `stores/useSessionCostSettingsStore.ts`
- `stores/useSessionDisplayStore.ts`
- `stores/useSkillsStore.ts`
- `stores/useSnippetsStore.ts`
- `sync/selection-store.ts`
- `sync/session-retention.ts`
- `sync/session-work-auto-done.ts`

check-imports also reports hot-module reaches through these: `sync/optimistic.ts` (via `useOpenChamberAccountStore`, `messageQueueStore`, `usePushDeliveryLocalOnly`, `session-retention`), `sync/message-ordering.ts` and `sync/session-cache.ts` (via `session-retention`), `sync/sanitize.ts` (via `useSessionAutoCleanup`). None of these run per streamed event from the settings screen; each needs its proof before admission.

## Phone

With `mobile` (`initialMobileStage`, `registerBackHandler`, `visiblePageSlugs`, `onClose`), `SettingsApp` renders the same `SettingsView` inline with `forceMobile` and `isWindowed` instead of the settings window, so the phone shell can show it full screen as React's `MobileApp` does. It counts as open while mounted.

## Fields that save when the focus leaves

The engine reports a blur after the view is gone, so closing the window under a focused field would lose its text. `SettingsWindow` calls `leaveField()` (`src/host/focus.ts`) before it closes. `Input` and `Textarea` answer with their `onBlur`. A field built on the engine's own input, or an editor, uses `onFieldLeave(save)` and passes on its `onFocus` and `onBlur`. `onFocusOut` on a view around a field comes a frame later and must not save.

## Checkbox rows that lock while they are pressed

A row that becomes unavailable by its own press keeps the focus, as React's `tabIndex={-1}` row does. NSH takes the focus from a disabled view, and `accessibilityState.disabled` counts as disabled too. So the row around stays an enabled `group` while it has the focus, and a disabled button inside it takes the state and the presses (`rowFocus` in `src/ui/row-focus.ts`). A pressed checkbox hands its focus to the row for that time. Each change builds the row again, and the focus events of the old row arrive after the new one has the focus, so `rowFocus` ignores events of a view that was replaced.
