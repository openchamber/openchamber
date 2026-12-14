# useAppFontEffects

The native root for `app`, `mobile-app`, and `electron-mini-chat-app` calls the hook under `useHook`. The VS Code React root keeps its own implementation. Supply the active enterprise policy as the second argument so sourced fonts follow the existing policy fallback.

The `target` belongs to the native theme owner. Its `apply` merges these font tokens with the generated native theme before publishing that theme. Keep the target stable until the active theme's font families change. A theme-supplied font precedes the system stack only for the corresponding default font preference. Choosing a built-in or custom font takes precedence.

`loadFont` receives the catalog's source descriptor. The native font owner decides how to register its bundled assets, or report unavailable sources, within native host policy. This hook does not use the DOM font loader or start a network request. Without a target the root's font styles remain in use.

There is no colocated React test. The HTML render theme integration test uses this hook to set browser document variables; native guests consume the merged theme snapshot instead of those document styles.
