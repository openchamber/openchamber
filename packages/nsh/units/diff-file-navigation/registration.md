# Diff file navigation registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { FileListFixture } from "./fixtures/diff-file-navigation";
```

```tsx
  ["diff-file-navigation", FileListFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { FileListFixture } from "./diff-file-navigation";
```

```tsx
  ["diff-file-navigation", FileListFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/diffView/DiffFileNavigation.tsx": {
      "module": "src/ui/diff-file-navigation.tsx",
      "exports": {
        "FileList": "FileList",
        "FileTree": "FileTree"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `FileList`, `FileTree` | `packages/ui/src/components/views/diffView/DiffFileNavigation.tsx` | `src/ui/diff-file-navigation.tsx` | The host passes the fully expanded tree. Native row layout animation moves existing rows during disclosure; it does not clone and clip departing rows. |
```

## Lifted props

- `expandedRows` is the result of `buildDiffTreeRows(changedFiles, new Set())` from `components/views/diffFileTree.ts`. The tree owns visibility, preserves the order and nesting in those rows, and opens ancestors on an external selection. With no rows the tree keeps its empty scroll frame.
- `reviewFileMark` supplies a row's lifted review values from the change request review context to the `review-file-mark` unit. No context means no mark.

## Needs from other units

- `file-tree-row-parts` supplies indentation, disclosure arrows, the sticky end lane and status letters. `file-type-icon`, `review-file-mark` and `file-reviewed-button` supply the row controls and labels. `diff-data` supplies the formatted counts for the flat list.
- `ScrollableOverlay` in this base scrolls vertically. The native tree keeps the review action on the trailing edge and truncates overlong names on a narrow pane.
- NSH announces the active file with `accessibilityState.selected`; its accessibility API has no DOM `aria-current`.

## React test coverage

The tree test starts with the two review buttons unpressed and pressed respectively. It checks that the file's accessibility button has no nested button, both marks call review exactly once with the appropriate `path` and `null` diff data, and selecting the file afterwards does not call review again.
