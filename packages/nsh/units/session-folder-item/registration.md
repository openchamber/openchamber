# session-folder-item registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionFolderItemFixture } from "./fixtures/session-folder-item";
```

```tsx
  ["session-folder-item", SessionFolderItemFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionFolderItemFixture } from "./session-folder-item";
```

```ts
  ["session-folder-item", SessionFolderItemFixture],
```

## packages/nsh/ui-units.json

The codemod could not translate this module and registered nothing; the entry by hand:

```json
    "components/session/SessionFolderItem.tsx": {
      "module": "src/ui/session-folder-item.tsx",
      "exports": {
        "SessionFolderItem": "SessionFolderItem"
      }
    },
```

## packages/nsh/theme/derived.json

`oc-group-label` is React's `@utility oc-group-label` (`packages/ui/src/index.css`), the folder name's color; beside `oc-title-rest`, then `node theme/codegen.mjs`:

```json
    "oc-group-label": "color-mix(in oklab, var(--foreground) 75%, var(--muted-foreground))",
```

## packages/nsh/src/ui/icons/names.json

Each in its sorted place; then `node tools/icons.mjs` (the SVG files are committed):

```json
  "folder-open",
  "pencil-ai",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`:

```ts
import icon_folder_open from "./folder-open.svg";
import icon_pencil_ai from "./pencil-ai.svg";
  "folder-open": icon_folder_open,
  "pencil-ai": icon_pencil_ai,
```

## packages/nsh/DOCUMENTATION.md

```md
| SessionFolderItem | `components/session/SessionFolderItem.tsx` | `src/ui/session-folder-item.tsx`: a session folder in the sidebar tree: the header row (chevron, folder icon open or closed, name with a tooltip, session count, project label, the collapsed activity mark) indented by depth, pressing it toggles; the actions shown on hover or focus within, or always on a phone (new session, rename, delete; only delete, for archived sessions, in the archived bucket); in-place rename (local, or driven by the host's draft) saved on submit or the check and cancelled with Escape or the cross; the body with sub-folders, the sessions, or "Empty folder" | `React.memo` has no counterpart. The dnd-kit `droppableRef` is `onHeaderLayout` (the header's bounds for the host's drop target). React's named `group/folder` hover and `group-has-[:focus-visible]` are `group-hover` and `group-focus-within`. The drop target's inset ring is a border. React selects the input's text when the host starts a rename; NSH focuses it (`autoFocus`) without selecting. The rename form's pointer and key propagation stops have no counterpart (the header's press does not reach through the form's buttons). The name's color is the `oc-group-label` derived token |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `onHeaderLayout?: (bounds) => void` | `droppableRef` (dnd-kit `useDroppable`'s `setNodeRef`) |

## Needs from other units

- `file-tree-row-parts` (not written yet): `FileTreeChevron` with `expanded` (an `arrow-right-s` icon turned 90° when expanded, the other way in RTL).
- `collapsed-activity-indicator` (not written yet): `CollapsedActivityIndicator` with `state`.
