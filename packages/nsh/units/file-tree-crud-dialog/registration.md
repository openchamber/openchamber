# File tree CRUD dialog registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { FileTreeCrudDialogFixture, fileTreeCrudDialogFixtureNames } from "./fixtures/file-tree-crud-dialog";
  ["file-tree-crud-dialog", FileTreeCrudDialogFixture],
  ...fileTreeCrudDialogFixtureNames.map((id) => [id, FileTreeCrudDialogFixture] as const),
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { FileTreeCrudDialogFixture, fileTreeCrudDialogFixtureNames } from "./file-tree-crud-dialog";
  ["file-tree-crud-dialog", FileTreeCrudDialogFixture],
  ...fileTreeCrudDialogFixtureNames.map((id) => [id, FileTreeCrudDialogFixture] as const),
```

## `packages/nsh/ui-units.json`

```json
    "components/layout/sidebarFilesTree/FileTreeCrudDialog.tsx": {
      "module": "src/ui/file-tree-crud-dialog.tsx",
      "exports": {
        "FileTreeCrudDialog": "FileTreeCrudDialog"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| File tree CRUD dialog | `layout/sidebarFilesTree/FileTreeCrudDialog.tsx` | `src/ui/file-tree-crud-dialog.tsx`: create file, create folder, rename and delete, with controlled input and submission | File operations and error toasts belong to the caller. The shared native dialog supplies the close button; its label is still English. |
```

## Fixture selection

Each fixture mounts one modal so only that modal receives keyboard and pointer input. Use the state ID as the fixture name, or pass `state` with the base unit name. The default is `file-tree-crud-dialog-base`. Use the viewport dimensions from `file-tree-crud-dialog.states.ts`; the narrow rename case uses 390 × 800 so the shared footer stacks its buttons. For interaction playback, select the fixture named by `from`.

Capture each fixture alias in both themes for layout parity. The headless test reads the states present in `react.{light,dark}.layout.json`; a default capture covers only the base case. The test also accepts per-state nodes combined into those files, keyed by each state's frame ID.

## Lifted props

None. `FileTreeDialogData` and `FileTreeDialogType` are type-only imports. The port selects the bottom sheet from the native platform and window size.

## Needs from other units

- `dialog/dialog`: translate the built-in close label with `dialog.common.actions.close` and expose a test ID on that control. The behavior test uses its current accessible name.
- `input/input`: forward an ID to the editable input as well as its styled wrapper. The interaction scripts type with keyboard keys after the dialog gives the field focus. The headless accessibility tree exposes the native field's name but no textbox role.
