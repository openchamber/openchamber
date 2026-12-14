# render-vs-code-app registration

## packages/nsh/harness/Harness.tsx

```
import { RenderVSCodeAppFixture } from "./fixtures/render-vs-code-app";
  ["render-vs-code-app", RenderVSCodeAppFixture],
  ["render-vs-code-app-settings", RenderVSCodeAppFixture],
  ["render-vs-code-app-chat", RenderVSCodeAppFixture],
  ["render-vs-code-app-managed", RenderVSCodeAppFixture],
  ["render-vs-code-app-bundled", RenderVSCodeAppFixture],
  ["render-vs-code-app-checking", RenderVSCodeAppFixture],
  ["render-vs-code-app-recheck", RenderVSCodeAppFixture],
  ["render-vs-code-app-recovery-failed", RenderVSCodeAppFixture],
  ["render-vs-code-app-recovery-pending", RenderVSCodeAppFixture],
  ["render-vs-code-app-cold-opencode", RenderVSCodeAppFixture],
  ["render-vs-code-app-cold-server", RenderVSCodeAppFixture],
  ["render-vs-code-app-warm-outage", RenderVSCodeAppFixture],
  ["render-vs-code-app-checking-outage", RenderVSCodeAppFixture],
  ["render-vs-code-app-narrow", RenderVSCodeAppFixture],
  ["render-vs-code-app-rtl", RenderVSCodeAppFixture],
  ["render-vs-code-app-uk", RenderVSCodeAppFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { RenderVSCodeAppFixture } from "./render-vs-code-app";
  ["render-vs-code-app", RenderVSCodeAppFixture],
  ["render-vs-code-app-settings", RenderVSCodeAppFixture],
  ["render-vs-code-app-chat", RenderVSCodeAppFixture],
  ["render-vs-code-app-managed", RenderVSCodeAppFixture],
  ["render-vs-code-app-bundled", RenderVSCodeAppFixture],
  ["render-vs-code-app-checking", RenderVSCodeAppFixture],
  ["render-vs-code-app-recheck", RenderVSCodeAppFixture],
  ["render-vs-code-app-recovery-failed", RenderVSCodeAppFixture],
  ["render-vs-code-app-recovery-pending", RenderVSCodeAppFixture],
  ["render-vs-code-app-cold-opencode", RenderVSCodeAppFixture],
  ["render-vs-code-app-cold-server", RenderVSCodeAppFixture],
  ["render-vs-code-app-warm-outage", RenderVSCodeAppFixture],
  ["render-vs-code-app-checking-outage", RenderVSCodeAppFixture],
  ["render-vs-code-app-narrow", RenderVSCodeAppFixture],
  ["render-vs-code-app-rtl", RenderVSCodeAppFixture],
  ["render-vs-code-app-uk", RenderVSCodeAppFixture],
```

## packages/nsh/ui-units.json

```
    "apps/renderVSCodeApp.tsx": {
      "module": "src/ui/render-vs-code-app.tsx",
      "exports": {
        "renderVSCodeApp": "renderVSCodeApp"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| VS Code entry | `apps/renderVSCodeApp.tsx` | `src/ui/render-vs-code-app.tsx` returns a root to the native host, with auth before compatibility and connection recovery mounted independently | The host acquires the VS Code runtime bridge and owns surface, preferences, appearance, Markdown preload, and recovery setup. |
```

## Lifted props

- `host.installPenDragRelay`, `initializePreferences`, `preloadMarkdownRenderer`, and `watchConnectionRecovery` correspond to the same shared startup responsibilities. A mounted root starts each supplied operation once and releases the pen relay and connection watch on unmount.
- `host.subscribeConnectionChange` connects the editor host's connection-state notification to the compatibility gate and releases the registration with that gate. The browser-only `openchamber:connection-status` event remains in the React fixture.
- `auth`, `compatibility`, `outage`, and `app` are the native child bindings for auth, OpenCode compat/recovery, server availability and the VS Code application panel. The authenticated branch skips standalone session auth by default only for the runtime explicitly marked VS Code, as React does for the extension bootstrap.
- Native locale, theme, fonts, Markdown presentation and debug setup are supplied by the native host before mounting. There is no DOM root lookup or React StrictMode behavior in the native renderer. The exported `renderVSCodeApp` returns JSX to the caller, which mounts it in the extension root.

## Needs from other units

- `session-auth-gate` exposes the native auth host; `open-code-compatibility-gate` supplies checks, recovery and listener cleanup; `server-unavailable-screen` owns the outage overlay and restart/retry controls; `vs-code-app` owns the runtime bridge and selects the chat or Settings surface.

## React test mapping

No React test is colocated with the entry point. The fixture invokes the real `renderVSCodeApp` with a VS Code bootstrap and simulated responses. The native tests assert boot binding arguments and cleanup, a connection-triggered compatibility check, disabled and retryable recovery, and that both cold and warm recovery mount outside the compatibility gate. Child units cover auth, compatibility and outage controls in isolation.
