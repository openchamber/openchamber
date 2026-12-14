# file-tree-search-field registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { FileTreeSearchFieldFixture } from "./fixtures/file-tree-search-field";
  ["file-tree-search-field", FileTreeSearchFieldFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { FileTreeSearchFieldFixture } from "./file-tree-search-field";
  ["file-tree-search-field", FileTreeSearchFieldFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/layout/sidebarFilesTree/FileTreeSearchField.tsx": {
      "module": "src/ui/file-tree-search-field.tsx",
      "exports": {
        "FileTreeSearchField": "FileTreeSearchField"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "file-search",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_file_search from "./file-search.svg";
  "file-search": icon_file_search,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| File tree search field | `layout/sidebarFilesTree/FileTreeSearchField.tsx` | `src/ui/file-tree-search-field.tsx` | Uses a native input ref and native menu and tooltip triggers in place of DOM refs and `asChild`. Search availability, results, loading and errors belong to the file tree. |
```

## Lifted props

None. `inputRef` is already a React prop and carries an NSH `InputRef` in the port.

## Needs from other units

- `src/ui/input/input.tsx`: forward the editable input's `InputRef` to let callers restore focus. This unit uses the shared field surface and edges with `nsh/base`'s `Input`.
- `src/ui/dropdown-menu/dropdown-menu.tsx`: `DropdownMenuRadioItem` takes a label but no leading icon. The field positions the two decorative icons beside the shared radio labels.
- `src/ui/button.tsx`: `Button` takes no tooltip prop. The regex hint uses a wrapper as its native tooltip anchor.

## Fixture notes

The React fixture tags its actual inputs, buttons and mounted portal content in place. The fixtures use the Ukrainian catalog and show both layout directions. `interactions.json` opens each menu selection and tooltip through its real trigger. No React test file sits beside the component. `.*` is regex notation and is also literal in React.

The regex hint opens on hover and on keyboard focus of its actual button. Toggling regex or clearing the query explicitly returns focus to the editable input. Fixture interactions target the editable input, while the layout test reads the native field shell's paint separately. Query, mode and regex tests check the values passed to each callback. Each visible control requires a corresponding React layout node.
