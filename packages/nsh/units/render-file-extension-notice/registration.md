# Register render-file-extension-notice

## `packages/nsh/harness/Harness.tsx`

```tsx
import { FileExtensionNoticeFixture } from "./fixtures/render-file-extension-notice";
  ["render-file-extension-notice", FileExtensionNoticeFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { FileExtensionNoticeFixture } from "./render-file-extension-notice";
  ["render-file-extension-notice", FileExtensionNoticeFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/files/view/renderFileExtensionNotice.tsx": {
      "module": "src/ui/render-file-extension-notice.tsx",
      "exports": {
        "renderFileExtensionNotice": "renderFileExtensionNotice"
      },
      "hand": true
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| File extension notice | `packages/ui/src/components/views/files/view/renderFileExtensionNotice.tsx` | `src/ui/render-file-extension-notice.tsx`: encoding warning takes priority over the Excalidraw suggestion; the action opens extension settings through the file canvas callback | The native Button has no tooltip trigger props. A wrapper anchors the tooltip and handles long press on touch. |
```

## Lifted props

`fileKinds` accepts `hasUnknownEncoding` and `suggestExcalidrawExtension` from `components/views/files/view/useFileKinds.tsx`. Without `fileKinds`, both flags are false, as when no file is selected and no unknown encoding was loaded.

`fileCanvas.openExcalidrawExtensionCard` remains the caller's callback and is typed from the `use-file-canvas` unit. The helper does not open Settings on its own. `t` is the React helper's existing translator argument and defaults to the native catalog.

## Needs from other units

The shared native `Button` has no tooltip or long-press props. On desktops it owns the role, label and activation. On phones and tablets the tooltip anchor owns those and the hold gesture, and `Button` draws the control.

The React module has no colocated tests or disabled or loading state. The encoding warning and empty branch show no action. The open tooltip is exercised on the real trigger through the interaction scripts.
