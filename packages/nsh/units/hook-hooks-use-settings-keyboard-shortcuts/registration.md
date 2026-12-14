# Settings keyboard shortcuts

`src/ported/hooks/useSettingsKeyboardShortcuts.ts` owns the settings-only action and its Escape fallback. The full native app keymap should use `handleSettingsShortcut` for its `open_settings` action. The React `VSCodeApp` stays in its webview; a native settings-only surface can mount `useSettingsKeyboardShortcuts` through `useHook`.

Provide a stable `SettingsShortcutHostContext` value for the settings-only surface:

- Register only `open_settings`, resolving current overrides and any prefix chord through the native dispatcher. Return the effective app-schema binding (`mod+comma` is reserved for VS Code).
- Deliver Escape after native focused controls and overlays have had the chance to consume it. Report IME composition, dropdown, dialog, Vim and suspension state instead of inspecting HTML event targets. `clearPrefix` returns `true` when Escape cancelled a prefix; window blur and typing into a different field clear the prefix in the dispatcher.

The settings-only tests in `useKeyboardShortcuts.test.tsx` cover settings dispatch without initializing chat, default VS Code key ownership, and Escape dismissal precedence. Prefix keyboard delivery belongs to the native keymap; the hook tests exercise the settings actions at that boundary. The full app's shortcuts remain owned by the native app dispatcher.
