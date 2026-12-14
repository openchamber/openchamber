# Application shell and startup

## `packages/nsh/harness/Harness.tsx`

```tsx
import { CompatibleAppFixture } from "./fixtures/app";
["app", CompatibleAppFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { CompatibleAppFixture } from "./app";
["app", CompatibleAppFixture],
```

## `packages/nsh/ui-units.json`

```json
"App.tsx": {
  "module": "src/ui/app.tsx",
  "exports": {
    "CompatibleApp": "CompatibleApp"
  }
},
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Application shell | `App.tsx` | `src/ui/app.tsx` | The native host owns bootstrap effects, runtime subscriptions and recovery operations; this unit composes the compatibility gate, startup views and app layout. |
```

## Lifted props

- `desktop`, `bootInjectionStatus`, `bootView`, and `slowStartupText` carry the resolved result of desktop detection, boot injection validation/backoff, and splash notices. `dismissDesktopBoot` is the host's restart or reload decision from `shouldRestartDesktopBootFlow`. The view never infers a successful boot from the absence of an error.
- `isInitialized`, `serverUnavailable`, `initRetryExhausted`, `initializationRecovery`, and `retryInitialization` carry config-store initialization, availability, retry backoff/exhaustion, and the result of the startup diagnostics and server-version reads. The owner discards stale responses on runtime changes, suppresses recovery on VS Code, and temporarily clears exhaustion for manual retry. The view prioritizes the older-server screen and verified diagnostics over the cached client error.
- `mountApp` accepts the runtime APIs and owns the long-lived startup subscriptions that React installs outside its content branches. These cover `startDiagnosticCapture`, startup tracing, memory counters, font/keyboard/layout effects, app-ready and splash events, install links, menu/tray actions, host action queue, desktop session links, routed and draft sessions, visibility and notification handling, and last-session restore. It also owns config initialization/recovery, session bootstrap/polling, integration authentication refresh, and the agent memory, browser/source-control/tracker/quota provider, guest catalog/marks, failover, routing, enterprise policy, relay limit and PWA sync hooks.
- `runtimeEndpointEpoch` remounts the runtime subtree or recovery screen; the host's pre-gate reset still owns endpoint and credential changes. `renderRuntime` scopes the native runtime APIs and sync provider for a mounted layout. The existing native bridges can provide these globally when no per-window wrapper is needed.
- `compatibilityProps`, `windowProps`, `effectsProps`, `appLinkProps`, `snippetProps`, `trustProps`, `updateToastProps` and `projectConfigToastProps` pass runtime-scoped inputs to the mapped units. `configUpdating` supplies the result of the config-update subscription. `aboutProps` and `memoryDebugProps` carry the owner open state, diagnostic data and actions for the already landed dialogs; retain `aboutProps` once opened to allow the close animation.

## Integration

- The native startup overlays and ErrorBoundary already exist in the base. Tooltip behavior is provided by the native controls. Onboarding, WindowLayout and the compatibility gate use the mapped units. Native imports are compiled directly, so the React chunk recovery and Suspense loading wrappers have no native UI counterpart.
- The desktop boot-helper tests remain with the helper. The app behavior covers the corresponding observed shell, chooser, recovery and splash outcomes, including malformed injection and the no-local-runtime chooser. The runtime retry and reconnect are exercised through the screen controls. No React test mounts `App.tsx` directly.
- The paired fixture renders the real React app with local endpoint responses and config-store state. The retry timer is shortened only inside the fixture. The default case is startup diagnostics; other cases use `case=<id>`.
- Runtime installation, the full provider tree, nested dialog behavior, and delayed host effects need integration verification with the pending units. `writer-check` does not mount either fixture or exercise those effects.
