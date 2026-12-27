# Start, sign-in and reconnect

`ConnectedApp` wraps the app once the server is known and follows React's `App` from there.

- **Web.** The page mounts without waiting for the event stream. `SessionAuthGate` asks for the password, passkey or account, `OpenCodeCompatibilityGate` follows, then the app. Once the home directory was known the gate keeps the app on screen, as React's does: the reconnect after sign-in makes it unknown for a moment, and hiding the app then would build it twice. The compatibility gate likewise rebuilds the app only when its verdict changes, not on every answer. Desktop and phone keep waiting for the stream's first `open` (`createConnectedRuntimeGate`) and have neither gate.
- **Startup.** `startup-initialization.ts` loads the config with React's retries (`retry-rounds.ts`); when all fail, the recovery screen takes over.
- **Stream state.** `state/connection-bridge.ts` writes the native stream's state into `useConfigStore`, as React's sync context does for its own stream. Lists read from `readableServer`, which is open before the stream is and closed only while a connection that was up is broken. A return reads again what the gap could have missed.
- **OpenCode's defaults.** `opencode-defaults.ts` reads OpenCode's own default agent and model for every folder whose catalog has loaded, as React's sync does when it opens a folder. A new chat started while the server is away needs them: without them it keeps the model from Settings, even one its catalog lacks. A failed read is repeated when the server returns.
- **Lost server.** `server-outage.tsx` shows the screen or the composer notice. The app has a view of its own beside it: the engine makes a component whose root is an expression again when a neighbour in the same view changes, which emptied open forms when the screen came. The sign-in banner in `SessionAuthGate` is kept apart from the app the same way. "Offline" for sends, forms and permissions is React's verdict (`action-availability.ts`), never the raw stream state.
- **After a sign-in** `Data.reconnect` wakes the native streams, which were refused and are waiting for their next attempt.

The web build's JavaScript runs in a blank frame of the page: `window.location` there is `about:blank` with the origin `"null"`. Shared code that needs the page's address, history or a reload uses `pageWindow()` (`@/lib/pageWindow`).
