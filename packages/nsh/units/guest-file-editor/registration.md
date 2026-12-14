# guest-file-editor registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GuestFileEditorFixture } from "./fixtures/guest-file-editor";
```

```tsx
  ["guest-file-editor", GuestFileEditorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GuestFileEditorFixture } from "./guest-file-editor";
```

```ts
  ["guest-file-editor", GuestFileEditorFixture],
```

## packages/nsh/ui-units.json

The codemod could not draft this module (`React.forwardRef`), so it wrote no entry; the entry is:

```json
    "components/views/files/GuestFileEditor.tsx": {
      "module": "src/ui/guest-file-editor.tsx",
      "exports": {
        "GuestFileEditor": "GuestFileEditor"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

No icons.

## packages/nsh/DOCUMENTATION.md

```md
| Guest file editor | `views/files/GuestFileEditor.tsx` | `src/ui/guest-file-editor.tsx`: `GuestFileEditor` opens the file channel (`lib/guests/file-editor-channel`, shared) at once for text and after `loadBytes` for binary files, reports `onTooLarge` over `GUEST_FILE_EDITOR_CONTENT_MAX` and `onLoadFailed`, shows the loading state until a channel exists and then the extension's `PluginPane` on the `file` surface; the `FileCanvasHandle` (`getContent`, `markSaved`) comes through a `ref` callback | `React.forwardRef` and `useImperativeHandle`: NSH has no element refs for components, so `ref` is a callback that receives the handle once; the handle reads the current channel when called, as React's handle is rebuilt with it |
```

## Lifted props

None: every module it imports is shared.

## Needs from other units

- `plugin-pane`: `PluginPane` with React's `mode`, `surface="file"` and `fileEditor: { editorId, channel }`, plus `testID` on its root.

The fixtures deliberately start before the guest catalog is ready. Text and accepted binary inputs hand off to the real pane, which renders no frame until the guest catalog resolves; pending, oversized and failed reads remain in the file loading state. Layout assertions require the outer frame in every case and the loading label where applicable. The reference mounts the sync and theme contexts that the real pane requires. Testing an installed editor's snapshot protocol end to end belongs to the pane integration.
