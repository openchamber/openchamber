# Folder-gone move registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { UseFolderGoneMoveFixture } from "./fixtures/use-folder-gone-move";
```

```tsx
  ["use-folder-gone-move", UseFolderGoneMoveFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { UseFolderGoneMoveFixture } from "./use-folder-gone-move";
```

```tsx
  ["use-folder-gone-move", UseFolderGoneMoveFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/useFolderGoneMove.tsx": {
      "module": "src/ui/use-folder-gone-move.tsx",
      "exports": {
        "useFolderGoneMove": "useFolderGoneMove"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `useFolderGoneMove` | `packages/ui/src/components/chat/useFolderGoneMove.tsx` | `src/ui/use-folder-gone-move.tsx` | Local sessions use the move dialog; machine sessions use their resolved checkout. The runtime host provides the active scope, checkout resolution, move state and authoritative move operation. |
```

## Lifted props

- `nodeId` comes from `nodeIdOfLocation` in `lib/locations/location.ts`. `machineCheckout` comes from the React hook's `useMachineCheckout`, including `machineProjectOfSession`, machine session evidence, project and sync stores, and matching a uniquely identified hub checkout. An unresolved machine checkout supplies no action.
- `movePending` comes from `useIsSessionWorktreeMovePending`. `requestProjectMove` hands the exact project move to `requestSessionTreeMove`; the host adds `buildSessionTreeMoveMessages` with `sessions.moveSession.success` and `sessions.moveSession.failed`.
- `activeSession` can supply the currently shown selection to a retained NSH caller. `readSession` reads the authoritative global entity at press time; `moveDescendants` delegates to `collectSessionMoveDescendants`. Without the record or descendant result there is no partial move.
- `dialogProps` carries the host routines and project choices required by `move-session-dialog`.

## Needs from other units

- `move-session-dialog` owns the focus trap, project rows, and directory explorer. The hook's consumer owns the disabled button and its tooltip; the React fixture renders that real consumer.
- Web, Electron desktop, VS Code, hosted mobile and Capacitor still use the existing runtime's availability checks. The native hook only renders the local picker or hands a remote request to its owning runtime.
