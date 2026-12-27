# Settings pages

`SETTINGS_PAGES` maps every settings slug to a ready page component, and `SETTINGS_SIDEBARS` maps the slugs whose React page has a sidebar of its own (`skills.installed`, `usage`, `magic-prompts`, `snippets`) to a ready sidebar. Each `*-host.tsx` fills a page unit's lifted props from the same stores, hooks and modules React's page reads, and calls the same store actions.

- `settings-target.ts` is React's settings target for an area (`useSettingsTarget` under `useHook`) and the props `SettingsProjectSelector` takes, as React's selector derives them. `chooseSettingsTarget` is React's target selection without the snippet-replacement confirmation.
- `jev-access.ts` is what React's `JevAccessNote` reads from the routing and enterprise policy stores.
- Pages whose React store is created per settings target (plugins, the skills catalog) use the ambient store on this computer and a store scoped with `captureSettingsDirectory` on a paired machine, as React's `SettingsDirectoryContext` does.
- MCP: the host always mounts `McpPage` and gives it `McpGrid` as `grid`, which the page shows while no server is selected. The page stays mounted under both, as React's does, so a save that is still waiting survives going back to the grid. The form comes from the selected server as React's hydration builds it. The page asks for the target's status on mount and on a target change, the global scope when no checkout is chosen, so the grid shows each server's real runtime state without a press on Refresh.
- MCP and Plugins save through the ported `useAutosave`. `prepareSave()` captures the open item, its draft and its directory when the edit is requested, so an edit waiting behind a slower save is written to the item it was typed in after another one opens. The queue is scoped by item. Here both go further than React: waiting edits of two items are both written, and a waiting edit of a plugin file is written after another file opens. React drops these.
- Plugins: the host carries React's `PluginEditor` state (draft hydration, the file read, the autosave) and gives the editor model to `PluginsPage`. The settings search opens its Add dialog with React's window event `openchamber:settings-open-plugin-add`.
- `requestSave` in the ported `useAutosave` takes the routine at the moment of the call. React waits for an effect, which it flushes before the next click; here the effect would run after that click had already opened another item, and the edit would be lost. Call it as `autosave().requestSave()`, so the hook has the latest draft first. A save still waiting when the app switches to another machine is dropped, so it never writes to the new one.
- The Commands and Agents hosts select fields, not whole stores, and read the directory through a `computed`, so an unrelated store write neither remakes a half-filled form nor repeats a read. They read stores through `select` or `track`, never by calling a store hook inside a `computed`: the pages read these values while their autosave hook runs, and a store hook called there takes a slot of that hook and breaks it.
- Account: both app roots hold the account store connection for the app's lifetime (`useAccountStoreConnection` in `testbuild/AppRoot.tsx` and `app/mobile-shell`), as React's `SyncAppEffects` does. Without it the store has no status until the page opens, and Settings does not list Account at all, so the page that would connect it cannot be reached.

## Unadmitted modules used

On the test-build line these packages/ui modules are imported although `shared-modules.json` does not admit them yet; they are the admission sweep's list for these pages.

| Module | Used by |
|---|---|
| `components/sections/classification/classifierSources.ts` | `jev-access.ts` |
| `components/sections/extensions/approveExtension.ts` | `extensions-host.tsx` |
| `components/sections/extensions/useInstallFolders.ts` | `extensions-host.tsx` |
| `components/sections/mcp/mcpImport.ts` | `mcp-host.tsx` |
| `components/sections/mcp/useMcpOAuthIntegration.ts` | `mcp-host.tsx` |
| `components/sections/shared/useIntegrationPolicyBlock.ts` | `mcp-host.tsx`, `plugins-host.tsx` |
| `components/sections/skills/catalog/catalogSettings.ts` | `skills-host.tsx` |
| `components/sections/usage/useUsageMachine.ts` | `usage-host.tsx` |
| `hooks/useAccountStorage.ts` | `account-host.tsx` (reaches `sync/optimistic.ts` through `lib/account/storage.ts` → `lib/openchamberEvents.ts` → `stores/messageQueueStore.ts`; check-imports reports it as a hot-path reach) |
| `hooks/useMcpSavedOAuthReconnect.ts` | `mcp-host.tsx` |
| `hooks/useEnrolmentFlows.ts`, `hooks/usePendingAccountLink.ts` | `account-host.tsx` |
| `lib/account/accountDevicesUrl.ts` | `account-host.tsx` |
| `lib/desktop.ts` | `settings-target.ts`, `extensions-host.tsx`, `usage-host.tsx` |
| `lib/gitApi.ts` | `extensions-host.tsx` |
| `lib/guests/capabilities.ts`, `install.ts`, `install-request.ts`, `load-catalog.ts`, `opencode-plugin.ts`, `service.ts`, `tabs.ts`, `updates.ts` | `extensions-host.tsx` |
| `lib/locations/location.ts` | `settings-target.ts`, `mcp-host.tsx`, `skills-host.tsx` |
| `lib/locations/nodes-api.ts` | `usage-host.tsx` |
| `lib/magicPrompts.ts` | `magic-prompts-host.tsx` |
| `lib/quota/index.ts` | `usage-host.tsx` |
| `lib/runtime-url.ts` | `extensions-host.tsx` |
| `lib/runtimeSurface.ts` | `extensions-host.tsx` |
| `lib/settings/machine-target.ts` | `settings-target.ts`, `plugins-host.tsx`, `skills-host.tsx` |
| `lib/source-control/providers/registry.ts` | `skills-host.tsx` |
| `stores/skillSwitch.ts` | `skills-host.tsx` |
| `stores/useEnterprisePolicyStore.ts` | `jev-access.ts`, `extensions-host.tsx`, `web-search-host.tsx` |
| `stores/useGitIdentitiesStore.ts` | `skills-host.tsx` |
| `stores/useMagicPromptsStore.ts` | `magic-prompts-host.tsx` |
| `stores/useMcpConfigStore.ts`, `stores/useMcpStore.ts` | `mcp-host.tsx` |
| `stores/useOpenChamberAccountStore.ts` | `account-host.tsx` |
| `stores/usePluginsStore.ts` | `plugins-host.tsx` |
| `stores/useQuotaStore.ts` | `usage-host.tsx` |
| `stores/useRoutingStore.ts` | `routing-host.tsx`, `jev-access.ts` |
| `stores/useSkillsCatalogStore.ts`, `stores/useSkillsStore.ts` | `skills-host.tsx` |
| `stores/useSnippetsStore.ts` | `snippets-host.tsx` |
| `stores/useWebSearchStore.ts` | `web-search-host.tsx` |
# Settings pages (NSH container)

`pages.tsx` maps each Settings page slug to the NSH unit that draws it and wires the unit to the same stores, hooks and server routes the React page in `packages/ui/src/components/views/SettingsView.tsx` uses. The units in `src/ui` take their data and actions as props; this container is the only place that decides where they come from.

## Invariants

- A page reads and writes the machine React's page targets. Behavior resolves its machine with `useSettingsTarget('opencode', 'machine')` and sends `remoteDirectoryHeaders` on every request, so a session on a paired machine never edits the hub's AGENTS.md.
- React's App refreshes the source-control and tracker registries at start; NSH's shells do too (`refreshIntegrationRegistries` when the app connects, `followIntegrationProviders` when the control stream comes back or the providers change), and the pages that read them (Git, Integrations) still refresh them on mount (`integration-registries.ts`).
- The OpenCode group (Providers, Agents, Commands, Behavior) reads its directory from `useSettingsTarget('opencode')`, which is what React's `SettingsMachineTarget` wrapper provides as `SettingsDirectoryContext`; the NSH settings shell has no such wrapper.
- `SETTINGS_SIDEBARS` holds the page sidebars React's `renderPageSidebar` mounts (Agents, Commands, Projects). The desktop and phone shells use the same registry so Settings can mount each live page and its sidebar by slug.
- Git identities live in packages/ui's `useGitIdentitiesStore`, which the Git view, the composer and Skills also read, so an edit in Settings reaches them. The store drops every answer for a runtime it was not reset to, and NSH does not run React's runtime-endpoint reset, so `app/boot.ts` resets it at boot and on each runtime switch.
- Escape in a project field saves what is typed and closes the window, as React's blur does in a browser. `ui/project-field-exit.ts` does this, and closes the edit dialog instead when the field is in it. It saves once per visit to a field: NSH reports a blur when the press lands and another when the field is removed (a tab switch, a closing window), before the first save has come back.
- The account picker in the identity editor passes `fitContent` with a wide `popupClass`: `fitContent` only caps a popup at its measured rows, so without a width the list stays as narrow as its trigger and cuts the rows.
- The Projects sidebar orders projects with NSH's ported `useProjectsInSidebarOrder`, not packages/ui's: that one reaches the sync layer's per-event modules.
- After the server's "Update now" applies, React reloads the page; NSH's UI is local, so About re-reads the server's version and re-runs the update and OpenCode checks instead.
- A form survives a refresh of what the page shows. A unit returns static JSX and reads its data inside attributes, `<If when>` and `<Each key>`; a body returned as `() => JSX`, or a block ternary around an input, is built again whenever something it reads changes, which drops the typed text, the caret and an open card. The shared containers in `ui/settings-section.tsx` are static for the same reason, so an input inside them keeps its element when a title, hint or disabled state changes.
- An edit form takes its starting values once. Providers keeps the edited configuration and its scope from the press on Edit, so a catalog refresh cannot swap them under a half-edited form; a page is built again only for another provider, directory or runtime, as React's keys do.
- An action that waits for an answer finishes where it started. Props and the current selection are live here, while React's closures keep the values of the press, so after an `await` and in `cleanup` a page uses what it stored at the start. A sign-in keeps its client, integration and folder (`AttemptOwner` in `ui/provider-o-auth-methods.tsx`): cancelled after a switch of folder or machine, it would otherwise stay open on the old one and the request would go to the new one. Signing in again to an account keeps the accounts as they were at the start, because the new credential becomes active before the sign-in ends and the previously active one has to be restored.
- Provider units call React's own modules when their host passes no replacement (`props.x ?? module`); fixtures pass replacements. So Providers, Claude Code, MCP and the machine pages get the same requests from every mount.
- Lists refresh after a change made elsewhere through `subscribeCatalogEvents` (`app/catalog-events.ts`). A native subscription ends with the component that made it, so `bootLikeReact` subscribes for every app root, before its once-only guard. The native list of these events (`catalog_event` in `sync/workspace.rs`) names the same ones as `lib/opencode/events.ts`; a new catalog event goes into both.
- The tunnel's QR code is an SVG (`tunnel-qr.ts`): React's PNG from the `qrcode` package is drawn on a canvas, which the native apps have none of.
- Account's "Sign in here too" comes from `sign-ins-here-too-host.tsx`, passed down as a function so that its reads start only where the block is drawn. A sync event refreshes its list while its dialog is open, so the block stays static JSX: built again, it would drop a typed token or start an OAuth attempt twice. The extensions removed on another machine come the same way from `extension-removals-host.tsx`.
- The player runs in a same-origin frame. Notification permission and push belong to the page around it, which `src/host/page.ts` reaches.
- Secrets are drawn with the input's `masked` exactly where React uses `type="password"`.
- An extension's ZIP is uploaded as bytes on the web: `Browse ZIP` opens the page's file picker and a drop is read by the native `FileDropZone` (up to 512 MiB). The hover handlers sit on the zone itself: on the web only the nearest view with any file-drag handler gets the drag, so on a view around the zone they never run and the drop hint stays hidden, and on a view inside it they take the file away from the zone. Where the app can ask for a path (`canRequestNativeDirectoryAccess`), the path is sent instead, as in React.
- React hooks run through `useHook` (`src/state/hooks`), not through ports: the page follows packages/ui's logic as it changes.
- The agent browser login setting requires a native desktop shell. A desktop-sized web window can show the Browser provider, but it cannot show or search for the login setting.

## Unadmitted modules used

The test-build line imports these packages/ui modules before the admission sweep proves them (`OPENCHAMBER_NSH_TEST_BUILD=1`). Each one needs its sweep entry in `shared-modules.json`.

| Module | Page | What it gives the page |
|---|---|---|
| `lib/settings/machine-target.ts` | Behavior | The machine picked in Settings or the session's machine |
| `lib/locations/location.ts` | Behavior | `remoteDirectoryHeaders` for that machine |
| `lib/runtime-fetch.ts` | Behavior | Requests with the runtime's auth and routing |
| `lib/responseStyle.ts` | Behavior | Preset instructions and the machine's response style settings |
| `lib/desktop.ts` | Behavior | `isVSCodeRuntime` |
| `stores/useGitIdentitiesStore.ts` | Git | Identities, the global identity and the default one |
| `lib/filesViewShowGitignored.ts` | Git | The "Show gitignored files" setting the Files view reads |
| `stores/useSourceControlAuthStore.ts` | Git, Integrations | Connected accounts: identity warnings, the editor's account list |
| `lib/source-control/providers/registry.ts` | Git, Integrations | The server's source-control providers and their icons |
| `stores/useTrackerAuthStore.ts` | Git, Integrations | `refreshTrackers`, as React's App runs at start |
| `components/sections/projects/useProjectSetup.ts` | Projects | The project's setup: actions, worktree commands, shared plans folder |
| `components/sections/projects/projectSettingsTabs.ts` | Projects | The tab store Settings search switches, and the tabs' "New" anchors |
| `lib/openchamberConfig.ts` | Projects | Writes of the project's setup and worktree wait |
| `lib/sharedTrustConfirmation.ts` | Projects | Trusting and resetting a shared setup |
| `lib/gitApi.ts` | Projects | `checkIsGitRepository` for the worktrees tab |
| `lib/environmentApi.ts` | Projects | The project's environment variables |
| `stores/useEnterprisePolicyStore.ts` | Projects | Enterprise mode for the environment tab |
| `stores/useCommandsStore.ts` | Commands | The commands, the selected one, its draft, create/update/delete |
| `stores/useAgentsStore.ts` | Agents | The agents, the selected one, its draft and permissions, create/update/delete |
| `lib/agentColors.ts` | Agents | The configured agent color |
| `stores/useMcpConfigStore.ts`, `stores/useMcpStore.ts` | Agents | MCP servers and their status for the permissions editor |
| `stores/useSkillsStore.ts` | Commands | Skills, which the commands list leaves out |
| `lib/sessionEvents.ts` | Projects | "Add project" asks for the directory dialog |
| `lib/trackers/registry.ts` | Integrations | The server's trackers |
| `lib/guests/capabilities.ts` | Integrations | Which bundled guests are active, which need approval |
| `lib/guests/install.ts`, `lib/guests/updates.ts`, `lib/guests/tabs.ts`, `lib/guests/load-catalog.ts` | Integrations | Catalog extensions: install, update, enable, uninstall |
| `lib/guests/oauth.ts`, `lib/guests/oauth-store.ts` | Integrations | Guest integrations' sign-in and settings |
| `lib/notifications/channels.ts` | Integrations | Notification channels |
| `lib/runtime-url.ts` | Integrations | Authenticated guest icon URLs |
| `lib/runtimeSurface.ts` | Integrations | Whether the catalog can be browsed here |
| `components/sections/openchamber/sourceControlProviderSettings.ts` | Integrations | Source-control instance settings copy and checks; `ui/source-control-instance-settings.ts` gives its i18n keys to the unit |
| `stores/useUpdateStore.ts` | About | Update check, download, restart, idle install; the connected server's update |
| `components/update/openCodeUpgrade.ts` | About | OpenCode's version and its upgrade |
| `hooks/useDesktopRemoteHostActive.ts` | About | Whether this desktop app is connected to a remote host |
| `lib/desktopNative.ts` | About | The desktop app's own version |
| `lib/updateCheckError.ts` | About | The update check's error message |
| `lib/web-update.ts` | About | "Update now" for the server: install, wait for the restart, check the running version |
| `components/sections/providers/useProviderIntegrations.ts` | Providers | The integration catalog: auth methods, connected accounts |
| `components/sections/providers/connectableProviders.ts` | Providers | The connect picker's list and the custom form's catalog |
| `components/sections/providers/providerAuth.ts` | Providers | Card statuses, auth cards, accounts, which sections show |
| `components/sections/providers/providerPolicy.ts` | Providers | Disabled providers, policy-blocked providers. It reaches `sync/sync-refs.ts` → `sync/optimistic.ts` and `sync/message-ordering.ts`; it only subscribes to catalog invalidation, which NSH's Rust sync never emits, but the reach needs a `hot-allowances.json` entry with a proof |
| `components/sections/providers/providerSource.ts` | Providers | Where a provider is configured; what removing it touches |
| `components/sections/providers/provider-key-writes.ts` | Providers | Saving keys, disconnecting |
| `components/sections/providers/custom-provider-persistence.ts`, `provider-creation-attempt.ts` | Providers | Creating and editing custom providers |
| `components/sections/providers/useProviderAccountRenewal.ts` | Providers | Switching, renaming, removing and renewing accounts |
| `components/sections/providers/useLocalProviderLogoPlan.ts`, `lib/customProviderLogos.ts`, `hooks/useMachineProviderLogo.ts` | Providers | Provider logos |
| `hooks/useProviderModelVisibility.ts` | Providers | Hiding models from the selectors |
| `components/sections/classification/classification-target.ts` | Providers | The classification page's routing store for the target machine |
| `components/sections/classification/classifierSources.ts` | Providers | The names of the classifier sources |
| `components/sections/providers/provider-oauth.ts` | Providers | Starting, polling and cancelling a sign-in, and a key form's extra fields |
| `components/sections/providers/discovered-model.ts` | Providers | The answer of "Find models" |
| `lib/opencode/integration-catalog.ts` | Providers | The integration client a sign-in uses |
| `lib/routing/routingApi.ts` | Providers | The classifier test request |
| `lib/persistence.ts` | Providers, Integrations | The save status, and the account-switch setting of servers without its route |
| `hooks/useProviderLogo.ts`, `lib/guests/provider-logos.ts`, `lib/customProviderIcons.ts` | Providers | A provider's chosen icon, uploaded image and extension logo (`ui/settings-provider-logo.tsx`) |
| `lib/guests/opencode-plugin.ts` | Extensions | Adding an extension's plugin to the global OpenCode config |
| `lib/numberFormat.ts` | Providers | Token counts on model rows |
| `hooks/useSettingsDirectory.ts` | Agents, Commands | `hasSettingsCheckout`: whether a project scope exists for the target |
| `lib/i18n/useI18n.ts` | Providers, Remote instances | packages/ui's `t` for the custom provider persistence, whose keys NSH's catalog type does not carry |
| `hooks/useMachineList.ts`, `lib/locations/nodes-api.ts` | Remote instances | Paired machines: list, retry, rename, slots, remove |
| `hooks/useAccountMachines.ts`, `hooks/useAccountMachineSource.ts`, `components/sections/machines/useAccountWindows.ts`, `stores/useOpenChamberAccountStore.ts` | Remote instances | Account machines and computers |
| `hooks/useAccountStorage.ts` | Remote instances | Which account devices hold keys. It reaches `sync/optimistic.ts` through `lib/account/storage.ts` → `lib/openchamberEvents.ts` → the message queue store; nothing per-event runs from Settings, but the reach needs a `hot-allowances.json` entry with a proof |
| `hooks/useAgentSlots.ts`, `hooks/useAutoIncludesLocal.ts`, `hooks/useProjectsFolderSetting.ts`, `hooks/usePreviewDomain.ts` | Remote instances | "This computer" fields |
| `hooks/useMachineUpdate.ts`, `lib/locations/machine-update.ts` | Remote instances | A machine row's update state and request. `app/shell/app-questions.tsx` asks before interrupting busy agents, for every page |
| `hooks/useMachineAccess.ts` | Remote instances | Whether account hubs may reach this machine |
| `components/sections/remote-instances/useDeviceClientAuth.ts` | Remote instances | Connected devices and pairing |
| `components/sections/remote-instances/desktopWindowControls.ts`, `useHostProbes.ts`, `lib/desktopHosts.ts` | Remote instances | The desktop app's saved servers (`desktop-servers.tsx`). Each change saves one entry, read again right before. A connect link keeps the entry's secret headers only when it leads to the same address and relay key |
| `stores/useDesktopSshStore.ts`, `lib/desktopSsh.ts` | Remote instances | SSH servers and their editor (`ssh-servers.tsx`). A password is saved only after the user agrees |
| `components/sections/machines/machine-error.ts`, `machine-row-text.ts` | Remote instances | Machine row texts, notices and errors |
| `hooks/useMachineCheckoutNavigation.ts`, `components/machine-work/machineWorkDialogState.ts`, `components/session/sidebar/projects/sessionProjectListActions.ts` | Remote instances | A machine row's checkout and "add project" actions |
