# Files view toolbar

## `packages/nsh/harness/Harness.tsx`

```tsx
import { UseFileToolbarFixture } from "./fixtures/use-file-toolbar";
["use-file-toolbar", UseFileToolbarFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { UseFileToolbarFixture } from "./use-file-toolbar";
["use-file-toolbar", UseFileToolbarFixture],
```

## `packages/nsh/ui-units.json`

```json
"components/views/files/view/useFileToolbar.tsx": {
  "module": "src/ui/use-file-toolbar.tsx",
  "exports": {
    "useFileToolbar": "useFileToolbar"
  }
},
```

## `packages/nsh/src/ui/icons/names.json`

```json
"braces",
"chat-1",
"download",
"hashtag",
"link",
"markup",
"save-3",
"text-wrap",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_braces from "./braces.svg";
import icon_chat_1 from "./chat-1.svg";
import icon_download from "./download.svg";
import icon_hashtag from "./hashtag.svg";
import icon_link from "./link.svg";
import icon_markup from "./markup.svg";
import icon_save_3 from "./save-3.svg";
import icon_text_wrap from "./text-wrap.svg";
"braces": icon_braces,
"chat-1": icon_chat_1,
"download": icon_download,
"hashtag": icon_hashtag,
"link": icon_link,
"markup": icon_markup,
"save-3": icon_save_3,
"text-wrap": icon_text_wrap,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Files view toolbar | `views/files/view/useFileToolbar.tsx` | `src/ui/use-file-toolbar.tsx` | The files view supplies the resolved mode, source, and file actions and the editor, clipboard and save adapters. |
```

## Lifted props

- `modeActions` and `sourceActions` take the resolved toolbar actions and source-editor flag from `buildFileModeActions` and `buildFileSourceActions`. The file owner computes the same actions from the file type, source mode, Markdown controls and read-aloud state. `useFileReadAloud` has no independent role in this row after its action is supplied.
- `fileActions` supplies `buildFileActions`'s result in the native toolbar format. It receives the computed path label, whether the path can be copied inline, and the local Open In submenu. The caller owns desktop capability, download, export, and clipboard actions.
- `clipboard`, `saveButtons`, and `saveShortcut` are the results of `useFileClipboard`, `useFileSaveButtons`, and the shortcut formatter. `editor.editorViewRef` is the native Go To Line view adapter. The other domains are borrowed by type only.

## Needs from other units

- `render-file-open-in-apps` returns `openInAppMenuItems`; `render-file-toolbar-path` renders the path and copy affordance; `render-file-save-status` returns the save/status element. They keep the named domain inputs from React and return NSH elements.
- `go-to-line-dialog` supplies the inline Go To Line variant and takes a native view adapter. `ActionToolbar` owns menu focus and folding. Its landed More trigger has the fixed ID `toolbar-more`, so the keyboard sequence for More uses the single `case=use-file-toolbar-source` fixture.

The reference fixture runs the real toolbar hook with file values, platform flags and callback fakes. The standalone local case supplies the desktop marker before rendering so the Open In submenu uses the real desktop gate. There is no React test for this hook. Native behavior tests check the file path queued for annotation, inline and menu copying, Go To Line open and close, saving and the exact selected file passed to download.
