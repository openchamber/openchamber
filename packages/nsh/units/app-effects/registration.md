# app-effects registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SyncRuntimeEffectsFixture } from "./fixtures/app-effects";
```

```tsx
  ["app-effects", SyncRuntimeEffectsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SyncRuntimeEffectsFixture } from "./app-effects";
```

```ts
  ["app-effects", SyncRuntimeEffectsFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/AppEffects.tsx": {
      "module": "src/ui/app-effects.tsx",
      "exports": {
        "SyncRuntimeEffects": "SyncRuntimeEffects",
        "SyncAppEffects": "SyncAppEffects"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| App effects | `apps/AppEffects.tsx` | `src/ui/app-effects.tsx`: `SyncRuntimeEffects` and `SyncAppEffects` (each a state of the fixture), which draw nothing, run the owner's runtime and app effects with `backgroundWorkEnabled`, and mount `FieldDictationHost` and `ThemeStateAttributes` | Every effect React runs here is an app hook outside the shared modules, so each group is one lifted prop (`units/app-effects/registration.md`); the mini-chat presence bridge (`BroadcastChannel` is a browser API: the NSH app has one window) |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `runtimeEffects` (`(backgroundWorkEnabled) => cleanup`) | `useSessionAutoCleanup`, `useSettingsFileSync`, `useQueuedMessageAutoSend(backgroundWorkEnabled && !isServerOwnedMessageQueue())`, and `SyncOptimisticBridge` (`useSync().optimistic` into `setOptimisticRefs`) |
| `appEffects` (`(backgroundWorkEnabled) => cleanup`) | `usePwaManifestSync`, `useWindowControlsOverlayLayout`, `useKeyboardShortcuts`, `useMouseHistoryButtons`, `useMergedWorktreeCleanup`, `useAccountStoreConnection`, `usePartLoadFailedNotice` |

## Needs from other units

- `field-dictation-host`: `FieldDictationHost` (its `client` stays optional).
- `theme-state-attributes`: `ThemeStateAttributes`.
