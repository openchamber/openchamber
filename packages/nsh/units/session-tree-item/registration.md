# session-tree-item registration

## packages/nsh/harness/Harness.tsx

```
import { SessionTreeItemFixture } from "./fixtures/session-tree-item";
  ["session-tree-item", SessionTreeItemFixture],
  ["session-tree-item-expanded", SessionTreeItemFixture],
  ["session-tree-item-flat", SessionTreeItemFixture],
  ["session-tree-item-hidden-children", SessionTreeItemFixture],
  ["session-tree-item-archived", SessionTreeItemFixture],
  ["session-tree-item-editing", SessionTreeItemFixture],
  ["session-tree-item-duplicate", SessionTreeItemFixture],
  ["session-tree-item-mobile", SessionTreeItemFixture],
  ["session-tree-item-narrow", SessionTreeItemFixture],
  ["session-tree-item-rtl", SessionTreeItemFixture],
  ["session-tree-item-uk", SessionTreeItemFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { SessionTreeItemFixture } from "./session-tree-item";
  ["session-tree-item", SessionTreeItemFixture],
  ["session-tree-item-expanded", SessionTreeItemFixture],
  ["session-tree-item-flat", SessionTreeItemFixture],
  ["session-tree-item-hidden-children", SessionTreeItemFixture],
  ["session-tree-item-archived", SessionTreeItemFixture],
  ["session-tree-item-editing", SessionTreeItemFixture],
  ["session-tree-item-duplicate", SessionTreeItemFixture],
  ["session-tree-item-mobile", SessionTreeItemFixture],
  ["session-tree-item-narrow", SessionTreeItemFixture],
  ["session-tree-item-rtl", SessionTreeItemFixture],
  ["session-tree-item-uk", SessionTreeItemFixture],
```

## packages/nsh/ui-units.json

```
    "components/chat/ErrorResponseDetails.tsx": {
      "module": "src/ui/error-response-details.tsx",
      "exports": {
        "ErrorResponseDetails": "ErrorResponseDetails"
      }
    },
    "components/chat/LongErrorText.tsx": {
      "module": "src/ui/long-error-text.tsx",
      "exports": {
        "LongErrorText": "LongErrorText"
      }
    },
    "components/chat/message/parts/PlainDiffFallback.tsx": {
      "module": "src/ui/plain-diff-fallback.tsx",
      "exports": {
        "PlainDiffFallback": "PlainDiffFallback"
      }
    },
    "components/chat/message/parts/toolRow/ToolScrollableSection.tsx": {
      "module": "src/ui/tool-scrollable-section.tsx",
      "exports": {
        "ToolScrollableSection": "ToolScrollableSection"
      }
    },
    "components/session/sidebar/sessions/SessionTreeItem.tsx": {
      "module": "src/ui/session-tree-item.tsx",
      "exports": {
        "SessionTreeItem": "SessionTreeItem"
      }
    },
    "components/views/git/ChangedPathLabel.tsx": {
      "module": "src/ui/changed-path-label.tsx",
      "exports": {
        "ChangedPathLabel": "ChangedPathLabel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SessionTreeItem | `components/session/sidebar/sessions/SessionTreeItem.tsx` | `src/ui/session-tree-item.tsx` passes row occurrence state to the native session row, renders its allowed descendants, and keeps archive/delete confirmation scoped to the mounted occurrence | Lineage, folder changes, and subtree mutation are host bindings. |
```

## Lifted props

- `listedChildrenFor` supplies `listedChildren` with the current `useSessionDisplayStore.showSubagentSessions` setting. If absent, the caller must pass an already filtered tree, and `node.children` is used directly.
- `resolveDescendantIds` supplies `collectParentIdDescendantIds` and the authoritative `collectSessionSubtreeIds` or `resolveSessionSubtreeIds` result. It takes the node and whether archived descendants are included. Without a resolver, a known parent fails safely rather than implying a root-only removal.
- `onRemoveSession` supplies `runSessionSubtreeAction` and its archive/delete/undo result handling. Both skip-confirm and confirm pass the same resolved session, operation, and descendant IDs. Supply it to enable actual archive/delete in the host.
- `selectSession`, `onRenameSession`, and `onRestoreSession` can supply host actions; their default is the admitted session UI store. Reselection, closings, editing state, and the mobile switcher remain controlled here. VS Code routing is a host integration, not part of this native selection action.
- `expandParentFolder` and `createFolder` provide the `useSessionFoldersStore` operations. `expandParentFolder` is idempotent for an already-open parent. A successful create uses the existing `startFolderRename` with the returned folder and original scope.
- `rowBindings` supplies the native row's lifted hooks, including `menuSupport` for the React `startSessionWorktreeMenuLoad` contract. Child occurrences get bindings resolved against their own session node.

## Needs from other units

- `session-node-item` and `confirm-dialogs` provide the row visual branches, actionable controls, and dialog focus and dismiss behavior. `QuickSessionAction` does not expose a row-scoped test ID in its native port, so the behavior tests use its accessible Archive label.
- React's memo comparator and profiling calls are React-specific. Signal props preserve live inputs without comparing render arguments.

## React tests mapped

- `SessionTreeItem.behavior.test.tsx`: duplicate titled sessions render as two occurrences of the same ID. A quick Archive on the pinned occurrence shows the archive warning, removing that occurrence while the warning is visible dismisses it, and re-adding it does not restore the warning or execute a removal.
- The tree tests also verify Enter on the expanded control, pointer collapse, child selection identity and directory, rename commit/cancel, and the exact descendant scope passed to confirmation. The row and dialog units own their internal menus and keyboard actions.
