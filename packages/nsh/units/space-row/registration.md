# space-row registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SpaceRowFixture } from "./fixtures/space-row";
```

```tsx
  ["space-row", SpaceRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SpaceRowFixture } from "./space-row";
```

```ts
  ["space-row", SpaceRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/spaces/SpaceRow.tsx": {
      "module": "src/ui/space-row.tsx",
      "exports": {
        "SpaceRow": "SpaceRow"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Sorted in; `instance.svg` is committed.

```json
  "instance",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_instance from "./instance.svg";
```

```ts
  "instance": icon_instance,
```

## packages/nsh/DOCUMENTATION.md

```md
| Space row | `session/spaces/SpaceRow.tsx` | `src/ui/space-row.tsx`: an isolated space's row (name, state and disk size, the network badge, the project folder and its not-found note, the status lines), Apply and Start or Stop with the actions menu and a context menu on desktop, or one actions button that opens the sheet on a phone | The spaces store's actions state and commands, the disk size and the path display are props (Lifted props in `units/space-row/registration.md`). The fixture's spaces have no journey in the store, so Apply and Start or Stop do not show on either side |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `spaceActions?: SpaceActionsState` | `useSpaceActions(entry.id)` of `spaces/spaceActionsState` (the spaces store's journey and running action): `actions`, `applicable`, `busy`, `unavailable`. Absent: no actions |
| `openSpaceAccess?` | Opens the access dialog from the row's menus: `openAccessDialog(spaceId)` |
| `spaceStatus?` | The data and callbacks `SpaceStatusLines` needs for this space (Lifted props in `units/space-status/registration.md`). Absent: no status lines |
| `openSpaceApply?: (spaceId) => void` | `openSpaceApply` of `spaces/spaceActionsState` |
| `pickSpaceAction?: (spaceId, action) => void` | `pickSpaceAction` of `spaces/spaceActionsState` |
| `openActionsSheet?: (spaceId) => void` | `useSpacesStore.getState().openActionsSheet` of `lib/spaces/spaces-store` |
| `diskSize?: string \| null` | `formatDiskSize(useSpaceDiskBytes(placeId, id))` of `lib/spaces/space-disk`. Absent: no size |
| `formatPathForDisplay?: (path) => string` | `formatPathForDisplay(path, homeDirectory)` of `lib/utils` with `useDirectoryStore`'s home directory. Absent: the path as it is |

## Needs from other units

- `space-actions` (`./space-actions`): `SpaceActionsMenu` with `spaceId`, `label`, `class`, `omit`; `SpaceMenuItems` with `spaceId`, `slots` (`Item`, `Separator` as NSH's context menu items), `omit`.
- `space-status` (`./space-status`): `SpaceStatusLines` with `spaceId`, `class`, `hideStopped`.
