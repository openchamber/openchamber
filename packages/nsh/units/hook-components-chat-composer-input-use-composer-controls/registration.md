# hook: components/chat/composer/input/useComposerControls

Port: `src/ported/components/chat/composer/input/useComposerControls.ts`. Same export, same dependencies and return.

## Replaced

- `useMobileViewportPin` is not called. It pins the `<form>` with inline styles and polls the visual viewport to work around mobile browsers that reopen the keyboard without resizing the page (#4326, #5072). NSH lays the phone composer out natively against `keyboardFrame()` (`src/mobile/MobileChat.tsx`), so there is no page to pin. `expansion.isMobileExpanded` and `mobileShell.mobileTextareaFocused`, which only fed the pin, stay in the dependency type for React's callers and are not read.
- `toggleDictation` / `startDictation` keep `window.dispatchEvent(new CustomEvent('openchamber:dictation-toggle', …))`; the window seam (`src/host/window.ts`) delivers it to every `window` listener. `detail.composer` is now the composer's root native view (`composerFormRef`, a `ViewRef`), which a dictation unit compares with its own the way `ComposerDictation` compares forms.
- `toast` from `@/components/ui` becomes NSH's `toast` (`src/ui/toast.ts`), same `error` / `info(title, { id })` calls.
- `editorState` is typed by the ported `useComposerEditorState`; `openMobileAttachSheet` blurs through the native editor handle.
- Relative imports become `@/` imports of the same packages/ui modules.

Unchanged under the hooks layer and the window seam: the stores (`useUIStore`, `useSessionGoalArmStore`, `useBtwStore`, `usePermissionHookStore`, `useRoutingStore`, `useEnterprisePolicyStore`, `useOpenCodeStartupStore`), `useSessionPermissionMode` and `useEffectiveDirectory` (the sync runtime `bridgePackagesUi()` provides), `usePermissionModesLock` (its `window` `focus` refresh fires from `lifecycle()` through the seam), `isTouchOnlyInput` (`matchMedia('(hover: none) and (pointer: coarse)')`, answered from the device idiom), the permission cycle with its runtime-key stale checks, the class strings and the abort acknowledgement effect.

## Not ported / depends on a consumer

- `useKeybind('toggle_permission_auto_accept', …)` registers with packages/ui's `shortcutRegistry`, but NSH delivers no `keydown` to `window`, and nothing in `src/` dispatches NSH's keymap to the registry yet. Until an app-level keymap bridge does, the permission auto-accept shortcut does nothing in NSH; the footer control (`handlePermissionModeCycle`) works.
- `useChatSurfaceMode` reads `ChatSurfaceContext`, which NSH does not provide, so it answers its default `'default'` (the main chat). A mini-chat surface has to provide `'mini-chat'` through `useHook`'s contexts.
- A dictation unit that listens for `openchamber:dictation-toggle` and owns the recording is not ported; until it is, the dictation buttons dispatch to no listener.
- Several imports read no DOM but are not in `shared-modules.json` (`useChatSurfaceMode`, `abortShortcutReach`, `composerText`, `useKeybind`, `usePermissionModesLock`, `useEffectiveDirectory`, `use-session-permission-mode`, `opencode-startup-gate`, `lib/utils`); the import checker has to admit them before a unit imports this port.

## Tests

None ported: packages/ui has no test of this module, and hosting it needs the sync runtime (`useSessionPermissionMode`, `useEffectiveDirectory`) that only an app with `bridgePackagesUi()` provides, so its proof belongs in the composer unit's app fixture: the class strings per surface, the dictation event's detail, the permission cycle and its lock path, and the single abort acknowledgement per new abort prompt.

## Importers in packages/ui

- `components/chat/ChatInput.tsx` (calls it), `components/chat/composer/input/renderComposerForm.tsx` (reads its classes and handlers)

Source only, not run.

## Lifted for check-imports

These packages/ui reads reach the sync layer's per-event modules (`tools/shared-ts/check-imports.ts`), so the hook takes them from its host instead of importing them; the types stay `import type`. The NSH app passes native counterparts, a test may pass packages/ui's own functions.

- `live.sessionPermissionMode(sessionId)` stands for `useSessionPermissionMode` (`sync/use-session-permission-mode.ts`); `live.effectiveDirectory` for `useEffectiveDirectory()`.
