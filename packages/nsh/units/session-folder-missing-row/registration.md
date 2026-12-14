# Session folder missing row registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SessionFolderMissingRowFixture } from "./fixtures/session-folder-missing-row";
```

```tsx
  ["session-folder-missing-row", SessionFolderMissingRowFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SessionFolderMissingRowFixture } from "./session-folder-missing-row";
```

```tsx
  ["session-folder-missing-row", SessionFolderMissingRowFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/SessionFolderMissingRow.tsx": {
      "module": "src/ui/session-folder-missing-row.tsx",
      "exports": {
        "FolderGoneMoveButton": "FolderGoneMoveButton",
        "SessionFolderMissingRow": "SessionFolderMissingRow"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "alert",
```

## `packages/nsh/src/ui/icons/index.ts`

```tsx
import icon_alert from "./alert.svg";
```

```tsx
  "alert": icon_alert,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `SessionFolderMissingRow` / `FolderGoneMoveButton` | `packages/ui/src/components/chat/SessionFolderMissingRow.tsx` | `src/ui/session-folder-missing-row.tsx` | Shows the missing folder and move action with the real host's checkout resolution. Native buttons do not expose React's pointer-down focus prevention. |
```

## Lifted props

- `directoryName` is the result of `formatDirectoryName`; `machineName` is the node mark's display name. `moveHost` carries the node ID and the other scoped results defined by `use-folder-gone-move`, including pending work and the destination checkout.
- `touch` is the host's composer layout input. The default uses the native idiom to pick the same 32px or 40px row height.

## Needs from other units

- `use-folder-gone-move` owns the local dialog and routed machine move. `Button` does not expose cancelable pointer down, so its click focus behavior is currently the native default. The full path uses an NSH tooltip in place of DOM `title`.
