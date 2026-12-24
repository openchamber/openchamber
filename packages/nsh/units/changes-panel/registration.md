# changes-panel registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ChangesPanelFixture } from "./fixtures/changes-panel";
```

```tsx
  ["changes-panel", ChangesPanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChangesPanelFixture } from "./changes-panel";
```

```ts
  ["changes-panel", ChangesPanelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/ChangesPanel.tsx": {
      "module": "src/ui/changes-panel.tsx",
      "exports": {
        "ChangesPanel": "ChangesPanel"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Sorted in; `arrow-go-back.svg` is committed.

```json
  "arrow-go-back",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_go_back from "./arrow-go-back.svg";
```

```ts
  "arrow-go-back": icon_arrow_go_back,
```

## packages/nsh/DOCUMENTATION.md

```md
| Changes panel | `views/git/ChangesPanel.tsx` | `src/ui/changes-panel.tsx`: the git changes list (group headers that collapse, extra rows before groups and after, flat or tree rows with indent guides and dividers, directory rows with revert and stage-all, long press to revert a directory on mobile), selected-file reveal, the first 30 visible paths, the revert file confirmation, and the revert all and revert directory dialogs; the list scrolls in `ScrollableOverlay` with its scroll memory and no scrollbar reserve, so rows span the full width; the 4 px above a later group header sit on the list row, because React's header margin collapses out of its row | `changesTree.ts` and `lib/device` are props (Lifted props in `units/changes-panel/registration.md`); without the tree module the panel shows the flat list. Rows above 1000 are not virtualized and `ProgressiveRows` is not used: every row mounts. `scrollSurface` is an NSH surface class for the scroll shadow, not React's CSS color. `DelegatedTooltip` is a `rowTooltip` on each control. The `@container` width for always-tree extra rows is not ported |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `changesTree?: ChangesTreeModule` | `TREE_INDENT_PX`, `buildChangesTree` and `flattenChangesTree` of `views/git/changesTree` (not in shared-modules.json). Absent: no tree view (the flat list), indent 0 |
| `isMobile?: boolean` | `useDeviceInfo().isMobile` of `lib/device`. Absent: `false` |

`useUIStore` (admitted) gives `gitChangesViewMode`; `revertFileQuestion` comes from the admitted `workingChangeGroups`.

## Needs from other units

- `change-row` (`./change-row`): `ChangeRow` with React's props.
- `changes-group-header` (`./changes-group-header`): `ChangesGroupHeader` with React's props.
- `changes-tree-rows` (`./changes-tree-rows`): `ChangesTreeDirectoryRow` and `ChangesTreeFileRow` with React's props.
- A port or admission of `views/git/changesTree.ts` (pure tree building), so the tree view needs no prop.
