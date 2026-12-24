# generated-images registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GeneratedImagesFixture } from "./fixtures/generated-images";
```

```tsx
  ["generated-images", GeneratedImagesFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GeneratedImagesFixture } from "./generated-images";
```

```ts
  ["generated-images", GeneratedImagesFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/GeneratedImages.tsx": {
      "module": "src/ui/generated-images.tsx",
      "exports": {
        "GeneratedImages": "GeneratedImages"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "download",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_download from "./download.svg";
```

```ts
  "download": icon_download,
```

The SVG file is committed.

## packages/nsh/DOCUMENTATION.md

```md
| Generated images | `chat/message/parts/GeneratedImages.tsx` | `src/ui/generated-images.tsx`: one markdown image per path (`generatedImageDestination`, shared), a download bar that shows on hover, focus or a coarse pointer, a toast when the download fails, the tool output dialog when no `onShowPopup` is given | `useEffectiveDirectory`, `useDeviceInfo`, and the download (`loadMessageImageBlob` of `markdown/markdownImageAssets` with `saveFile`) are not shared: lifted props. The VS Code check (`isVSCodeRuntime`) has no counterpart: NSH never runs as the VS Code webview, so the download bar always shows. `React.Suspense` around the lazy dialog has no counterpart; NSH has no `:has()`, so the bar shows while a pointer-focused button holds focus too, not only a keyboard focus. The dialog's open state is raised by the markdown renderer's image gallery press, so no unit fixture reaches it |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `directory?: string` | `useEffectiveDirectory()` of `@/hooks/useEffectiveDirectory`; absent is React's `undefined ?? ''` |
| `isMobile?: boolean` | `useDeviceInfo().isMobile` of `@/lib/device`; absent is React's desktop value `false` |
| `downloadImage?: ({ path, directory, sessionId, messageId }) => Promise<void>` | `loadMessageImageBlob` of `components/chat/markdown/markdownImageAssets.ts` and `saveFile` of `components/chat/message/parts/saveFile.ts`; absent fails and shows React's `chat.image.downloadFailed` toast |

## React tests

| React test | NSH assertion |
|---|---|
| `generatedImageDestination.test.ts` "keeps a path with spaces one destination" | The `generated-images-spaces` state draws one image from a path with spaces |
| `generatedImageDestination.test.ts` "turns a Windows path into a file URL" | The `generated-images-windows` state draws one image and its download carries the raw Windows path |

Both cases also run unchanged in the shared-ts QuickJS proof, since the module is in `shared-modules.json`.

No other React test file accompanies the component.

## Not ported

- `group/generated-image` is written as `group`: NSH's class engine has no named groups.
- `has-[:focus-visible]:opacity-100` is written as `group-focus-within:opacity-100`: NSH has no `:has()`. The bar therefore also shows when the download button holds pointer focus.
- `isVSCodeRuntime()`: NSH never runs as the VS Code webview, so the download bar is always drawn.
- `React.Suspense` around the lazy `ToolOutputDialog`: NSH has no lazy chunks; the unit imports the dialog directly.
- The own tool output dialog is ported but its open state is reachable only through the markdown renderer's image gallery press (`onShowPopup`), which is another unit's control. Neither fixture can drive it, so no layout state covers it and the behavior test does not open it.
- The unit draws no text of its own in a prop-driven state: its only strings are the download tooltip (shown by the ported tooltip on hover) and the failure toast (behavior test, `chat.image.downloadFailed`). There is no translated or long *unit* text state; the `generated-images-long-name` state carries the markdown renderer's long filename label instead.
- An empty list is `mt-2`, not `my-2`: React's two margins collapse through an empty box into 8 px, and NSH adds them up.

## Needs from other units

- `markdown-renderer`: `MarkdownContent` with React's `content`, `mediaMode`, `directory`, `settled`, `sessionId`, `messageId`, `onShowPopup`, `enableFileReferences`.
- `tool-output-dialog`: a named export `ToolOutputDialog` with React's `popup`, `onOpenChange`, `isMobile` (React's module exports it as the default, loaded lazily).
- `action-toolbar` (landed): `ToolbarTooltipButton` takes `id`, `label`, `icon`, `onSelect` here, as it is.
