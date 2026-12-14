# electron-mini-chat-app registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ElectronMiniChatAppFixture } from "./fixtures/electron-mini-chat-app";
  ["electron-mini-chat-app", ElectronMiniChatAppFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ElectronMiniChatAppFixture } from "./electron-mini-chat-app";
  ["electron-mini-chat-app", ElectronMiniChatAppFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/ElectronMiniChatApp.tsx": {
      "module": "src/ui/electron-mini-chat-app.tsx",
      "exports": {
        "ElectronMiniChatApp": "ElectronMiniChatApp"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mini Chat app root | `apps/ElectronMiniChatApp.tsx` | `src/ui/electron-mini-chat-app.tsx`: root layout, background effects, app dialogs and composer's double-Escape stop | The native window launcher supplies configuration, bootstrap, presence, routing and the Sync bridge. |
```

## Lifted props

| Prop | React source and default |
|---|---|
| `config` | `readMiniChatConfig`; absent opens a regular chat draft without a directory or project override. |
| `currentDirectory` | `useDirectoryStore.currentDirectory`; absent uses the launch directory. |
| `sessionUnavailable` | `useSessionUnavailable` result; absent means the session has not been declared unavailable. The launcher must keep React's five-second timeout and reset it for an explicit draft or a session that becomes renderable. |
| `mountProviders` | Host setup supplying `RuntimeAPIContext` and the existing `bridgeSync` source before layout. A host that already installed the bridges can omit this. The app registers `apis` for non-hook consumers while mounted. |
| `mountHostEffects` | Window bootstrap: `MiniChatBootstrap`, `MiniChatPresencePublisher`, `useRecentSessions`, `useAppFontEffects`, `usePushVisibilityBeacon`, `useWindowTitle`, `useRoutingSync`, `useRootScrollLock`, `usePartLoadFailedNotice` and non-Escape shortcuts. The host owns config initialization and retry, selecting or routing to the actual session owner, project worktree invalidation, and presence publication/unsubscription. |
| `runtimeEffects` | Shared `SyncRuntimeEffects` adapter. Mini Chat always enables background work. |
| `resolveComposerTarget`, `abortBlocked`, `interrupt` | Sync-derived current session and live activity, dropdown/dialog dismissal guard, and `stopCurrentOperation`. Absent leaves Escape unhandled. The second Escape uses the same session and runtime as the first. It interrupts with `resume: true` and does not touch the editor text. |

## Needs from other units

- `mini-chat-layout` exposes composer and unavailable IDs through `composerTestID` and `unavailableTestID`. Its actual Mini Chat composer must call `onComposerEscape` only for unhandled, non-IME Escape inside its main editor, honor its consumed result, and call `onComposerBlur` when leaving the editor. Dialogs and dropdowns take Escape before the composer.
- `app-effects` takes `runtimeEffects` and `backgroundWorkEnabled`. The theme attributes, app-link confirmation, snippet dialog, global question dialogs, OpenCode trust dialog and toaster use their existing app root placements.

## Fixture notes

The reference uses the real Mini Chat root and seeds the real session store with a busy session. The native fixture installs the RuntimeAPI and Sync bridges before mounting the app, then supplies the same live session to the composer. The source abort test maps to one exact session interrupt with `resume: true` on the second Escape and an assertion on the surviving draft text.
