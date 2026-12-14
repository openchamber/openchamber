# Folder gone pane registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { FolderGonePaneFixture } from "./fixtures/folder-gone-pane";
  ["folder-gone-pane", FolderGonePaneFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { FolderGonePaneFixture } from "./folder-gone-pane";
  ["folder-gone-pane", FolderGonePaneFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/FolderGonePane.tsx": {
      "module": "src/ui/folder-gone-pane.tsx",
      "exports": {
        "FolderGonePane": "FolderGonePane"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "alert",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_alert from "./alert.svg";
  "alert": icon_alert,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Folder gone pane | `components/session/FolderGonePane.tsx` | `src/ui/folder-gone-pane.tsx` | The host supplies the folder name, node ID and machine name. NSH has no `status` role; a polite live group announces the title and message. The path uses a native hover tooltip. Chromium's `title` tooltip is outside its layout tree, so the replay compares after the pointer leaves and the headless test checks the open tooltip. |
```

## Lifted props

- `directoryName` carries `formatDirectoryName(directory)` from `@/lib/utils`. Without it, the pane uses `directory`, or `/` for an empty directory.
- `nodeId` carries `nodeIdOfLocation(directory)` from `@/lib/locations/location`. No ID selects the local message.
- `machineName` carries `useNodeMark(nodeId)?.name` from `@/lib/locations/nodes-store`. A missing or empty machine name uses `sessions.sidebar.group.machine`; the local message ignores it.
