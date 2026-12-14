# Files view tree panel

## `packages/nsh/harness/Harness.tsx`

```tsx
import { RenderFileTreePanelFixture } from "./fixtures/render-file-tree-panel";
["render-file-tree-panel", RenderFileTreePanelFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { RenderFileTreePanelFixture } from "./render-file-tree-panel";
["render-file-tree-panel", RenderFileTreePanelFixture],
```

## `packages/nsh/ui-units.json`

```json
"components/views/files/view/renderFileTreePanel.tsx": {
  "module": "src/ui/render-file-tree-panel.tsx",
  "exports": {
    "renderFileTreePanel": "renderFileTreePanel"
  }
},
```

## `packages/nsh/src/ui/icons/names.json`

```json
"file-add",
"upload-2",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_file_add from "./file-add.svg";
import icon_upload_2 from "./upload-2.svg";
"file-add": icon_file_add,
"upload-2": icon_upload_2,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Files view tree panel | `views/files/view/renderFileTreePanel.tsx` | `src/ui/render-file-tree-panel.tsx` | Tree disclosure and file operations stay with their owners; the panel forwards the native input and list refs. |
```

## Lifted props

- `fileDirectory`, `fileOpening`, `operations`, `scope`, `search`, `tabs`, and `uploads` still take the same values and callbacks as React. The hooks that produce them are type imports only.
- `fileTreeRendering.renderTree(path, depth)` supplies the native subtree. `fileTreeRendering.treeListRef` forwards a native `ViewRef` for the owner, and `search.searchInputRef` forwards the native `InputRef`. The panel owns its clear-and-refocus action even without an external ref.
- `showGitignored` and `setShowGitignored` supply the result and setter from `filesViewShowGitignored.ts` to the toggle unit.
- `t` accepts the caller's translator and otherwise uses NSH's translator.

## Needs from other units

- `FileTypeIcon({ filePath, extension, class })` from `file-type-icon`.
- `GitignoredToggleButton({ class, iconClass, showGitignored, onToggle, testID })` from `gitignored-toggle-button`.
- `use-file-tree-rendering` supplies the `renderTree` callback through the existing `fileTreeRendering` contract. The port of that unit owns the container-relative overlay geometry inside tree rows. NSH has no CSS container-query equivalent here.
- The landed `Input` does not forward a native input ref, so the panel uses its exported field chrome around NSH's ref-capable input. The landed `ToolbarTooltipButton` does not support a button size override; the panel composes the same `Button` and tooltip primitives at the React toolbar's 32-point size.

Native text truncation keeps the end of paths while aligning with the interface's start edge. The two fixtures reuse the same search snapshots and supply matching content to the `renderTree` callback. The standalone `case=render-file-tree-panel-gitignored-pressed` fixture seeds the real global React setting; the default fixture reaches it through the toggle interaction.

No React tests target `renderFileTreePanel.tsx`. The behavior tests assert the exact paths passed to creation, selection and upload, the retry transition, disabled upload, and keyboard focus after clearing a search.
