# Source board pickers registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SourceBoardProjectPickerFixture } from "./fixtures/source-board-pickers";
  ["source-board-pickers", SourceBoardProjectPickerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SourceBoardProjectPickerFixture } from "./source-board-pickers";
  ["source-board-pickers", SourceBoardProjectPickerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sourceBoard/SourceBoardPickers.tsx": {
      "module": "src/ui/source-board-pickers.tsx",
      "exports": {
        "SourceBoardProjectPicker": "SourceBoardProjectPicker",
        "SourceBoardRepositoryPicker": "SourceBoardRepositoryPicker",
        "SourceBoardContainerPicker": "SourceBoardContainerPicker"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "folder-3",
  "linear",
  "record-circle",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_folder_3 from "./folder-3.svg";
import icon_linear from "./linear.svg";
import icon_record_circle from "./record-circle.svg";
  "folder-3": icon_folder_3,
  "linear": icon_linear,
  "record-circle": icon_record_circle,
```

## packages/nsh/DOCUMENTATION.md

```md
| Source board pickers | `sourceBoard/SourceBoardPickers.tsx` | `src/ui/source-board-pickers.tsx`: project and repository search in popovers and sheets, hierarchical containers and tracker account switching | The caller supplies sidebar project order, tracker capabilities, connected accounts and account activation. |
```

## Lifted props

- `orderedProjects` supplies the result of `useProjectsInSidebarOrder`; the default is the order of `projects`.
- `projectName` supplies the project name used for fuzzy search, including `formatDirectoryName`; the default search includes the explicit project label and path.
- `theme` supplies the theme from `useThemeSystem` to the shared project label and sheet, which draw project icons.
- `projectMapping` and `multipleAccounts` are the flags from the tracker descriptor. The default is false for each, as for an unknown tracker.
- `connectedAccounts` is the account list from a connected tracker status. The default is empty, as for a disconnected tracker or an unloaded status.
- `activateAccount` switches the requested provider and account through the runtime API and saves the returned status. The account menu is unavailable without it.

## Controls and dependency contracts

- Project and repository triggers are buttons named by the picker label. Click, Enter and Space open the popup; the desktop input takes focus, and Escape or selection restores focus to the trigger. Up and Down move option highlight; Enter selects the highlighted ID. A new session of the popup starts with an empty query. The query is a textbox named by its search label; rows are selectable options. The project and repository triggers have no disabled state.
- Mobile sheet rows are buttons named by the project or repository label. Press or keyboard activation chooses a row and closes the sheet. Project sheet search, row IDs (`<trigger-id>-<project-id>`) and focus are owned by `draft-target-selectors`, whose `ProjectLabel` and `ProjectPickerSheet` supply the project rendering.
- The container trigger is a button named by the provider's container label. It opens a menu; keyboard or pointer selection picks a named radio item. The pending switch disables the trigger, and the no-mapping/no-switch branch has no trigger. Container IDs pass through unchanged; the All row passes null.
- The landed button API has no `aria-haspopup` prop. Native popover and menu components own opening, focus and dismissal.
- The landed radio item accepts a label rather than children. The picker indents the row for nested containers. To retain a full-width hover fill on a nested row, the shared radio item would need to accept indentation on its inner label.
