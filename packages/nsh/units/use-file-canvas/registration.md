# use-file-canvas registration

## packages/nsh/harness/Harness.tsx

```tsx
import { UseFileCanvasFixture } from "./fixtures/use-file-canvas";
```

```tsx
  ["use-file-canvas", UseFileCanvasFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { UseFileCanvasFixture } from "./use-file-canvas";
```

```ts
  ["use-file-canvas", UseFileCanvasFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/view/useFileCanvas.tsx": {
      "module": "src/ui/use-file-canvas.tsx",
      "exports": {
        "useFileCanvasState": "useFileCanvasState",
        "useFileCanvas": "useFileCanvas"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| File canvas hooks | `views/files/view/useFileCanvas.tsx` | `src/ui/use-file-canvas.tsx` by hand: `useFileCanvasState` (the remount nonce, dirty and saved flags as getters over signals with React-style setters, the editor, dirty, binary, wrapper and last-edit refs as `{ current }` objects), `useFileCanvas` (a binary canvas remounted when its file reloads, the guest file editor while the canvas shows, read-only rules, a load problem switching back to edit with a toast, the Excalidraw extension card) | `canvasElement` is a reactive element (a function) instead of a value computed per render; React's `key` remount is an `Each` over the canvas key; the wrapper `<div>` ref is not filled (no DOM element); `files` is typed as the `writeFile`/`uploadFile` it reads |
```

## Lifted props

None: the hook takes React's inputs; `useUIStore` (`openSettingsAt`) is admitted. `t` is NSH's `t`.

## Live inputs

The input's fields are read where they are used, never destructured at setup: a caller passes getters over its current bindings (`FilesView` does), so the canvas always sees the current draft, file and editor, as React's re-render does. `guestCanvasDocument(input)` gives the document an extension editor opens: the selected file's path and the current draft. A text file opens only once it is the loaded file (`loadedFilePath`), so an editor never starts from an earlier file's draft or from the empty draft of a file still loading, and the key follows the document path, the remount nonce and the editor, as React's `key` does. Callbacks handed to `GuestFileEditor` (`saveNow`, `handleCanvasUnsupported`, `loadCanvasBytes`) call the current bindings' functions. `tests/app/file-canvas.test.tsx` drives the canvas through getter-backed inputs: a file opens with its loaded content, and a tab switch opens the next file in a new editor.

## Needs from other units

- `guest-file-editor`: `GuestFileEditor` with React's props and a callback `ref` that receives the `FileCanvasHandle`.
- The files view hooks that build this hook's inputs (`use-file-assets`, `use-file-preview-rendering`, and the rest of `views/files/view`): their results read inside a reactive scope (getters or accessors), so the canvas follows them.
