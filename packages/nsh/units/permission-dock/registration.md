# permission-dock registration

## packages/nsh/harness/Harness.tsx

```tsx
import { PermissionDockFixture } from "./fixtures/permission-dock";
```

```tsx
  ["permission-dock", PermissionDockFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PermissionDockFixture } from "./permission-dock";
```

```ts
  ["permission-dock", PermissionDockFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/PermissionDock.tsx": {
      "module": "src/ui/permission-dock.tsx",
      "exports": {
        "PermissionDock": "PermissionDock"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Permission dock | `chat/PermissionDock.tsx` | `src/ui/permission-dock.tsx`: the composer's floating panel for the blocking permission requests of a session and its subagents: the header (question mark, collapse chevron, title, from-subagent badge, progress), one step dot per request when there are several, the tool's icon and name, the request body in a scroll area with shadows and the dock's actions; a reveal request selects and expands its request; nothing while hidden or without requests | The requests, reveal, reply, subagent check and the phone's available height are lifted props (see the unit's `registration.md`); `AnimatePresence` (the panel's own motion belongs to `composer-floating-panel`); `max-h-[50vh]` is half of `windowSize()`; `overscroll-contain` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `permissions` | `useScopedBlockingPermissions(sessionId, directory)` (`sync/session-request-hooks.ts`) |
| `subscribeReveal` | `useRequestReveal(ids, onReveal)` (`sync/request-reveal.ts`) |
| `respond` | `usePermissionResponse(permission).respond` (`chat/usePermissionResponse.ts`, which also binds the reply shortcuts); the unit tracks the in-flight reply itself, per request |
| `isFromSubagent` | `useIsRequestFromSubagent(sessionID)` (`chat/requestSource.ts`) |
| `availableMaxHeight` | `useMobileAutocompleteMaxHeight(bodyRef, !collapsed, 320)` |

## Needs from other units

- `composer-floating-panel`: `ComposerFloatingPanel` with `role`, `ariaLabel`, `compact`, `header`, children and `testID`.
- `permission-card`: `PermissionRequestContent` with `permission`; `PermissionActions` with `permission`, `isResponding`, `onRespond`, `variant`.
- `permission-tool-presentation`: `getPermissionToolPresentation(permission)` returning `{ icon: JSX.Element; name: string }`.
