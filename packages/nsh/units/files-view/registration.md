# files-view registration

## packages/nsh/harness/Harness.tsx

```
import { FilesViewFixture } from "./fixtures/files-view";
  ["files-view", FilesViewFixture],
  ["files-view-selected", FilesViewFixture],
  ["files-view-loading", FilesViewFixture],
  ["files-view-error", FilesViewFixture],
  ["files-view-hidden", FilesViewFixture],
  ["files-view-mobile-tree", FilesViewFixture],
  ["files-view-mobile-file", FilesViewFixture],
  ["files-view-mobile-tree-error", FilesViewFixture],
  ["files-view-narrow", FilesViewFixture],
  ["files-view-rtl", FilesViewFixture],
  ["files-view-uk", FilesViewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { FilesViewFixture } from "./files-view";
  ["files-view", FilesViewFixture],
  ["files-view-selected", FilesViewFixture],
  ["files-view-loading", FilesViewFixture],
  ["files-view-error", FilesViewFixture],
  ["files-view-hidden", FilesViewFixture],
  ["files-view-mobile-tree", FilesViewFixture],
  ["files-view-mobile-file", FilesViewFixture],
  ["files-view-mobile-tree-error", FilesViewFixture],
  ["files-view-narrow", FilesViewFixture],
  ["files-view-rtl", FilesViewFixture],
  ["files-view-uk", FilesViewFixture],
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
    "components/views/FilesView.tsx": {
      "module": "src/ui/files-view.tsx",
      "exports": {
        "FilesView": "FilesView"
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
| Files view | `components/views/FilesView.tsx` | `src/ui/files-view.tsx` composes the native tree, viewer, toolbar, previews, comments, and dialogs | The host supplies file lifecycle and runtime bindings from the unadmitted view hooks; the native tree owns scroll restoration. |
```

## Lifted props

- `isMobile` comes from `useDeviceInfo`; `showMobilePageContent` comes from `useFileLayout`. Both default to false.
- Optional `bindings` carries the results of unadmitted view hooks. Without bindings, there is no selected file and the viewer shows the empty desktop prompt.
- `assets`, `comments`, `preview`, `toolbar`, `artifacts`, `canvas`, `content`, `html`, `markdown`, `source`, and `extension` provide the file document, draft, editor, runtime APIs, preview and action bindings from `useRuntimeAPIs`, `useFileThemes`, `useFileDocument`, `useFileDraft`, `useFileSaving`, `useFileKinds`, `useFileViewModes`, `useFileDiagram`, `useFilePreviewModes`, `useFileEditor`, `useFileEditorExtensions`, `useFileMarkdownPreview`, `useFileMobileKeyboard`, `useFileNavigationMask`, `useFileExternalActions`, and `useFileFreshness`.
- `canvasState` (optional) is the caller's `useFileCanvasState()`, so the hooks that compose the bindings (`useFileSaving`, `useFileOpening`, `useFileKinds`, `useFileClosing`, `useFilePreviewModes`) and the canvas share one state; without it the view creates its own. The Files screen (`src/app/files/files-view-bindings.tsx`) passes it.
- `treeRows`, `tree`, and `searchResultsFor` provide the results of `useFileScope`, `useFileTabs`, `useFileDirectory`, `useFileOpening`, `useFileOperations`, `useFileSearch`, `useFileUploads`, `useGuestActions`, and the runtime/device checks. Loading and failed directory reads do not take the saved scroll position.
- `dialogs`, `discard`, `imageFullscreen`, and `uploadElements` pass through `useFileOperations`, `useFileCloseState`, `useFileClosing`, `useFileImageFullscreen`, `useFileImageNavigation`, and `useFileUploads`. Hosts own the file navigation and keybinding effects of the original React hooks.

## Needs from other units

The component composes the native child modules listed in the unit map. Where the base lacks a child module, writer-check allows its import without verifying the interface. Recheck those interfaces when combining the branches, especially the source editor's native refs and preview assets, and operation dialog props.

- `render-file-viewer` (on the branch): `renderFileViewer` with React's arguments plus `testID`.
- `render-file-source-editor`: the files view passes `filePreviewRendering: { blockWidgets: preview.blockWidgets() }` itself (the host's `source` binding no longer carries it), so the editor draws the comment cards and inputs of `useFilePreviewRendering`, and each focused input stays above the phone keyboard through the editor's `onCommentFocus`.

## React test mapping

`FilesView.tsx` has no colocated test. The native tests exercise its composition and tree-to-viewer navigation. The scenarios in `files/view/unsavedText.test.tsx` invoke the underlying file lifecycle hooks directly: per-file drafts, autosave, save/discard, write races, canvas/diagram changes, watcher reconciliation, and clean close remain owned by the lifted bindings and are not verified by this wrapper's fixture.
