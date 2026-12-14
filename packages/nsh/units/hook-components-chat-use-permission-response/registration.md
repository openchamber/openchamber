# Permission response hook

Import from `src/ported/components/chat/usePermissionResponse.ts` in `permission-card` and `permission-dock`. Host the hook with `useHook`, and key its owner by session and request ID, as with the React card.

- Provide a stable `PermissionResponseHostContext` value per window and runtime. It supplies the session action, the live connection gate, the resolved shortcut bindings and the native shortcut subscription. With no host, no permission can be answered.
- Provide `PermissionResponseColumnContext` for the pinned chat. Native shortcut dispatch must read the focused chat column and deliver the canonical keystroke (for example `alt+shift+enter`) synchronously. A handler returning `true` consumes it. The most recently mounted unanswered card in that column owns shortcuts. Register with the window's input-priority shortcut dispatcher; never route an unknown window or column to a pinned card.
- The host resolves current settings to canonical single chords from the app's shortcut schema, using an empty string for an unassigned action. The hook's helper accepts those results and a native keystroke rather than a DOM `KeyboardEvent`.

The ported `PermissionCard.test.ts` covers the shortcut cases on reply values. The disconnect case from `FormsInChat.test.tsx` concerns both this hook and the form UI; the permission side is covered separately. The remaining form, permission summary and presentation assertions belong to their own modules.
