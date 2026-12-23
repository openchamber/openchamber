---
name: ui-api-decoupling
description: Use when creating or modifying OpenChamber shared UI data access, OpenCode SDK calls, `RuntimeAPIs`, runtime fetch/auth/URLs, authenticated browser assets, bridges/proxies, runtime switching, or server API routes.
---

# UI API Decoupling

## Core Boundary

Only `packages/ui/src/lib/opencode/` sees OpenCode wire types. Use `@opencode/client` through `opencodeClient` for 2.x `/api/*`; elsewhere consume `lib/opencode/model.ts`. Adapters own transport, auth, serialization and platform mechanics. Shared features own domain decisions and never hardcode origins, localhost, ports or credentials.

## Choosing the API

| Need | Correct path |
|---|---|
| Official OpenCode endpoint | `opencodeClient` or its SDK client |
| SDK gap for official OpenCode | Narrow documented wrapper in `opencodeClient` preserving request fidelity |
| OpenChamber HTTP route | `runtimeFetch('/api/...')` |
| Runtime-owned capability | Extend `RuntimeAPIs` and implement each applicable runtime |
| Browser-owned authenticated URL | Runtime URL resolver and scoped URL auth |
| SSE/WebSocket | Owning realtime transport; see `relay-transport` |

## Name The Surfaces Before Editing

For changes to availability or behavior across runtimes, account for web, Electron, VS Code, hosted mobile and Capacitor. Trace native sequences across shell, renderer and server where platform guards differ. Make unsupported behavior explicit so an accidental fallback cannot look like success. When preparing a PR, record applicability and unknowns in its *Affected surfaces* table.

## Load References By Task

| Task | Reference |
|---|---|
| Iframes, downloads, raw images, object URLs, URL tokens | `references/browser-assets-and-auth.md` |
| Adding runtime capabilities, VS Code behavior, Electron privilege/security, unsupported runtime behavior | `references/runtime-parity.md` |
| Locating API implementations or their tests, registering routes or switching runtimes | `references/implementation-map.md` |

## Rules

1. **Call official OpenCode APIs through the SDK**, preserving its method, body, headers, query, auth, and abort signal.
2. **Keep OpenChamber routes explicit.** Register them before the generic OpenCode proxy.
3. **Use runtime APIs for runtime-owned capabilities.** Components consume hooks/providers, not runtime globals.
4. **Resolve runtime state at call time.** Do not cache runtime base URLs, resolver output, credentials, or SDK clients across endpoint switches.
5. **Let transport own auth.** HTTP uses runtime bearer handling; browser/realtime URLs use scoped short-lived URL auth where headers are impossible.
6. **Never put long-lived client credentials in URLs.** Do not manually append URL tokens.
7. **Authoritative fetches signal failure.** Adapters return a distinct failure result (`sync-state-invariants`, *Failure Is Not Empty*).
8. **Keep privileges at the native/runtime boundary.** UI visibility and prompts are not authorization.
9. **Parse at the boundary.** Treat external, persisted, bridge, IPC, and network payloads as unknown until a schema, parser, or narrow constructor produces the trusted type consumed by shared code. Do not validate fields and then continue passing the raw payload.
10. **Model the real contract.** Prefer precise result/state unions and required dependencies over loose strings, boolean combinations, optional callback bags, `any`, or repeated casts. Make unsupported runtime behavior and failure distinct from valid empty success.
11. **Keep adapters deep and bridges thin.** Hide meaningful protocol or platform mechanics behind an intention-revealing runtime operation; do not add pass-through layers that only rename SDK, fetch, or bridge calls.
12. **Name the active directory on location-scoped reads.** The middleware starts that location with its MCP servers, so one read per known project is a fan-out (`opencode-v2`, *Every directory-scoped read starts a location*).

## HTTP Decision Rules

Pass route paths directly to `runtimeFetch`:

```ts
await runtimeFetch('/health');
await runtimeFetch('/api/config/settings');
await runtimeFetch('/api/fs/raw', { query: { path } });
```

Do not immediately fetch a URL produced by `getRuntimeUrlResolver()`. Use the resolver only when the browser/realtime API itself consumes the URL:

```ts
const imageSrc = getRuntimeUrlResolver().authenticatedAsset('/api/fs/raw?path=diagram.png');
const eventUrl = getRuntimeUrlResolver().sse('/api/event');
```

Plain `fetch` is reserved for intentional external origins that are not the active OpenChamber/OpenCode runtime.

## Runtime Switch Safety

On a runtime switch, follow affected endpoint and credential changes through clients, transports, stores and caches. Key caches by runtime identity where IDs, paths, or URLs can collide. Reset or reconnect affected state through the established runtime-switch flow.

Re-parse values obtained after a switch at their owning boundary. A type established for one runtime response does not make cached raw data from another runtime trustworthy.

## Verification

Exercise applicable transport, bridge, proxy and auth paths in the runtimes that implement them. Check request fidelity (including abort, query and body), route precedence, scoped token allowlists, privilege enforcement outside the renderer, explicit unsupported results and endpoint/auth/cache isolation on switch.
