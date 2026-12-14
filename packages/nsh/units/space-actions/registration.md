# space-actions registration

## packages/nsh/harness/Harness.tsx

```
import { SpaceActionsFixture } from "./fixtures/space-actions";
  ["space-actions", SpaceActionsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { SpaceActionsFixture } from "./space-actions";
  ["space-actions", SpaceActionsFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "key",
  "stop",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_key from "./key.svg";
import icon_stop from "./stop.svg";
  "key": icon_key,
  "stop": icon_stop,
```

## packages/nsh/ui-units.json

```json
    "components/session/spaces/SpaceActions.tsx": {
      "module": "src/ui/space-actions.tsx",
      "exports": {
        "SpaceMenuItems": "SpaceMenuItems",
        "SpaceActionsMenu": "SpaceActionsMenu",
        "SpaceActionsSheet": "SpaceActionsSheet",
        "SpaceDeleteDialog": "SpaceDeleteDialog"
      }
    },
```

(`node tools/icons.mjs` writes `stop.svg` and `key.svg`, which are committed.)

## packages/nsh/DOCUMENTATION.md

```md
| SpaceMenuItems, SpaceActionsMenu, SpaceActionsSheet, SpaceDeleteDialog | `components/session/spaces/SpaceActions.tsx` | `src/ui/space-actions.tsx` | Everything these read from the spaces store (`lib/spaces/spaces-store`, not shared) and everything they do through it (`spaceActionsState`, `space-repair`) are lifted props: the menu's actions, applicability, busy and unavailable flags; apply, access and the picked action; the open sheet and delete dialog with their space's name, unsaved chats and applicability; the archived-chats notice. `isMobile` and the archive page are read and set on `useUIStore`, as React. A slot `Item` takes React's `className`, `disabled`, `onClick` and children. The delete dialog's lines are one `DialogDescription` each (React puts them as spans in one description). The menu button's `title` is a row tooltip. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `menu` (items, menu, sheet) | `useSpaceMenuActions(spaceId)` of `components/session/spaces/spaceActionsState` (`spaceMenuActionsOf`, `isSpaceApplicable`, `isSpaceActionUnavailable`, the busy action, `useProjectHasSetup`); absent: no actions, not applicable, not busy |
| `onApply` | `openSpaceApply(spaceId)` |
| `onAccess` | `useSpacesStore.getState().openAccessDialog(spaceId)` |
| `onPick` | `pickSpaceAction(spaceId, action)` (remove opens the delete dialog, the rest run) |
| `SpaceActionsSheet.spaceId`, `name`, `onClose` | `useSpacesStore` `actionsSheet`, the journey entry's name, `closeActionsSheet()` |
| `SpaceDeleteDialog.spaceId`, `name`, `unsaved`, `applicable`, `onClose`, `onConfirm`, `onApplyFirst` | `useSpacesStore` `deleteDialog`, the entry's name, `deleteUnsaved`, `isSpaceApplicable(entry)`, `closeDeleteDialog()`, `runSpaceAction(spaceId, "remove", { deleteUnsavedChats })`, `openSpaceApply(spaceId)` |
| `SpaceDeleteDialog.archivedNotice`, `onArchivedNoticeShown` | `useSpacesStore` `archivedNotice` and `noteChatsArchived(null)` |

## Needs from other units

- `space-status` (not written yet): `SpaceStatusLines` with `spaceId`, `className`, `onAction`.

## Fixture notes

The sheet and the delete dialog are store-driven overlays; the fixture shows the menu items in plain slots (as React allows) for running, busy, exited, damaged, missing and omitting spaces, and the dropdown trigger. The React fixture fills the spaces store's journey and busy actions to match.
