# html-render-frame registration

## packages/nsh/harness/Harness.tsx

```
import { HtmlRenderFrameFixture } from "./fixtures/html-render-frame";
  ["html-render-frame", HtmlRenderFrameFixture],
  ["html-render-frame-waiting", HtmlRenderFrameFixture],
  ["html-render-frame-inline-decline", HtmlRenderFrameFixture],
  ["html-render-frame-answered", HtmlRenderFrameFixture],
  ["html-render-frame-declined", HtmlRenderFrameFixture],
  ["html-render-frame-unanswered", HtmlRenderFrameFixture],
  ["html-render-frame-not-drawn", HtmlRenderFrameFixture],
  ["html-render-frame-script-error", HtmlRenderFrameFixture],
  ["html-render-frame-report-failure", HtmlRenderFrameFixture],
  ["html-render-frame-loading", HtmlRenderFrameFixture],
  ["html-render-frame-later", HtmlRenderFrameFixture],
  ["html-render-frame-rejected", HtmlRenderFrameFixture],
  ["html-render-frame-offline", HtmlRenderFrameFixture],
  ["html-render-frame-shared", HtmlRenderFrameFixture],
  ["html-render-frame-mobile", HtmlRenderFrameFixture],
  ["html-render-frame-vscode", HtmlRenderFrameFixture],
  ["html-render-frame-narrow", HtmlRenderFrameFixture],
  ["html-render-frame-rtl", HtmlRenderFrameFixture],
  ["html-render-frame-uk", HtmlRenderFrameFixture],
  ["html-render-frame-ui", HtmlRenderFrameFixture],
  ["html-render-frame-refused", HtmlRenderFrameFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { HtmlRenderFrameFixture } from "./html-render-frame";
  ["html-render-frame", HtmlRenderFrameFixture],
  ["html-render-frame-waiting", HtmlRenderFrameFixture],
  ["html-render-frame-inline-decline", HtmlRenderFrameFixture],
  ["html-render-frame-answered", HtmlRenderFrameFixture],
  ["html-render-frame-declined", HtmlRenderFrameFixture],
  ["html-render-frame-unanswered", HtmlRenderFrameFixture],
  ["html-render-frame-not-drawn", HtmlRenderFrameFixture],
  ["html-render-frame-script-error", HtmlRenderFrameFixture],
  ["html-render-frame-report-failure", HtmlRenderFrameFixture],
  ["html-render-frame-loading", HtmlRenderFrameFixture],
  ["html-render-frame-later", HtmlRenderFrameFixture],
  ["html-render-frame-rejected", HtmlRenderFrameFixture],
  ["html-render-frame-offline", HtmlRenderFrameFixture],
  ["html-render-frame-shared", HtmlRenderFrameFixture],
  ["html-render-frame-mobile", HtmlRenderFrameFixture],
  ["html-render-frame-vscode", HtmlRenderFrameFixture],
  ["html-render-frame-narrow", HtmlRenderFrameFixture],
  ["html-render-frame-rtl", HtmlRenderFrameFixture],
  ["html-render-frame-uk", HtmlRenderFrameFixture],
  ["html-render-frame-ui", HtmlRenderFrameFixture],
  ["html-render-frame-refused", HtmlRenderFrameFixture],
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
    "components/chat/message/parts/HtmlRenderFrame.tsx": {
      "module": "src/ui/html-render-frame.tsx",
      "exports": {
        "ShownPage": "ShownPage"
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
    "components/views/git/ChangedPathLabel.tsx": {
      "module": "src/ui/changed-path-label.tsx",
      "exports": {
        "ChangedPathLabel": "ChangedPathLabel"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```
  "download",
  "fullscreen",
  "markup",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_download from "./download.svg";
import icon_fullscreen from "./fullscreen.svg";
import icon_markup from "./markup.svg";
  "download": icon_download,
  "fullscreen": icon_fullscreen,
  "markup": icon_markup,
```

## packages/nsh/DOCUMENTATION.md

```md
| Rendered chat page | `chat/message/parts/HtmlRenderFrame.tsx` | `src/ui/html-render-frame.tsx`: chooses shared pages, UI programs or HTML; owns loading, measured height, fullscreen, annotations and download affordances, answers, notes, decline, and the script-error report | The NSH build has no iframe or sandboxed HTML surface. A trusted host adapter must render HTML under the same origin, filesystem, network and input restrictions. The fixture renders a fixed sample in native controls and drives the same host events; it does not execute HTML. Without the adapter the page cannot be drawn and a waiting call can still be declined using its answer adapter. |
```

## Lifted props

- `resolvePageAsk` supplies `usePageAsk`'s live or later-page answer state.
- `readRenderedHtml` supplies `useRenderPageHtml`; null is loading, not empty content. The adapter is responsible for obtaining and checking image grants before inserting bytes.
- `renderSandboxedHtml` replaces `HtmlRenderDocument`. It must isolate each document from the app and its credentials, verify event source and user activation, reject invalid bridge messages, and forward only the allowed browser events. It also owns the bootstrap, theme updates, scroll/key routing, selection/marks, contained layout, and user-initiated external links. No production sandbox is provided by this unit.
- `theme`, `downloadHtml`, `canAnnotate`, `isAnnotating`, `toggleAnnotation`, `selectionMenuProps` stand for the browser theme, file save, annotation, and scoped selection hooks respectively. Download builds the themed file and picks a safe filename inside the host adapter.
- `answerRenderedPage` supplies the typed host answer endpoint; `mergePageNote` supplies `withPageNote` with the same serialised-data limit and summary behavior. Neither a non-user activation nor an unavailable answer transport is treated as a successful answer.
- `dispatchPageWaiting`, `chatActionUnavailable`, `isMobile`, `isVSCodeRuntime` and `sharedPageProps` provide the viewport, recovery, runtime and shared-page bindings.

## Needs from other units

- `note-field`: ported `ShortTextarea`, `NoteToggle`, and `NoteOnlyButton`, including autofocus, controlled input and the IDs used by the fixture.
- `page-ask-status`, `ui-page-frame`, `text-selection-menu`, and `shared-page-card`: keep the same status, UI and share types; the HTML host supplies selection events rather than a DOM container ref.

## React test mapping

`htmlRender.test.ts`, `htmlRenderPage.test.ts`, `useHtmlRenderTheme.test.tsx` and `renderPageImages.test.ts` cover the browser document and its transport. Native behavior assertions cover measured height, controlled fullscreen and Escape, dispatch of the exact session/call and page or note answer, Decline placement, mobile and VS Code paths, image loading, waiting versus Answer Later and script report success/failure. Browser message parsing, quote marks, pixels inside arbitrary documents, image grants, and theme injection cannot be proven by a native sample; their tests remain with the sandbox adapter and React bootstrap.
