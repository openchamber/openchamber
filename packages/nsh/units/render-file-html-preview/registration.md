# render-file-html-preview registration

### packages/nsh/harness/Harness.tsx

```ts
import { RenderFileHtmlPreviewFixture } from "./fixtures/render-file-html-preview";
  ["render-file-html-preview", RenderFileHtmlPreviewFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { RenderFileHtmlPreviewFixture } from "./render-file-html-preview";
  ["render-file-html-preview", RenderFileHtmlPreviewFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/files/view/renderFileHtmlPreview.tsx": {
      "module": "src/ui/render-file-html-preview.tsx",
      "exports": {},
      "values": {
        "renderFileHtmlPreview": {
          "name": "renderFileHtmlPreview"
        }
      },
      "hand": true
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| render-file-html-preview | `components/views/files/view/renderFileHtmlPreview.tsx` | `src/ui/render-file-html-preview.tsx` | A render helper, written by hand (the codemod does not take one). The preview is a `WebView` (`src` for a URL, `html` for a document) instead of the sandboxed `iframe`; `htmlPreviewFrameRef` is a `WebViewRef` callback. The argument types are the fields React picks from `useFileAssets`, `useFileDocument` and `useFileTabs`, written as plain shapes (`FileHtmlPreviewAssets`, …). The VS Code `srcDoc` path (a `<base>` tag and `SANDBOX_STORAGE_SCRIPT` through `insertHeadMarkup`) is the `vscodeDocument` argument; NSH never runs as VS Code. Not ported: the `sandbox` flags (a web view's page runs in its own process; the app's `webview` capabilities limit where it goes). React has no tests of this helper. |
```

## Lifted props

- `vscodeDocument`: React's VS Code document: the file with `<base href>` and `SANDBOX_STORAGE_SCRIPT` inserted by `insertHeadMarkup` (`components/chat/message/parts/htmlRender`, `lib/browser/sandboxStorage`, not admitted).

## Needs from other units

- use-file-assets: its NSH port should give `htmlPreviewFrameRef` as a `WebViewRef` callback and `annotateWhenLoadedRef` as `{ current }`, the shapes this helper takes.
