# Mobile deep-link handlers

`mobile-app` calls `useMobileDeepLinkHandlers` under `useHook`. It supplies
`registerDeepLinkHandlers` from its navigation owner. The owner still parses
and queues intents, waits for a ready runtime, and unregisters these callbacks
when the shell detaches. The hook receives navigation intents from that owner
and never registers a URL scheme or switches instances itself.

`blurFocusedInput` replaces the DOM's active-element lookup. The shell supplies
the currently focused native input's blur action, the back-layer cleanup, sidebar
focus and overview state operations, and the settings page resolver. The settings
owner resolves section names from links before applying them. The hook keeps the
phone sheet and tablet sidebar choices. Web, Electron, VS Code, hosted mobile
and Capacitor retain their existing entry points.

No React test directly imports this hook. Tests for URL parsing, intent routing,
and queued delivery belong to `deepLinks` and `deepLinkNavigation`.
