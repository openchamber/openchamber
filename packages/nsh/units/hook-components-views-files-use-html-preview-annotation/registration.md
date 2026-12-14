# hook: components/views/files/useHtmlPreviewAnnotation

Port: `src/ported/components/views/files/useHtmlPreviewAnnotation.ts`. Tests: `tests/ported/components/views/files/useHtmlPreviewAnnotation.test.ts`. Source only, not run.

## Replaced

- `frameRef: RefObject<HTMLIFrameElement | null>` becomes `RefObject<WebViewRef | null>`: NSH shows the HTML preview in a native `WebView`.
- The return keeps `{ isAnnotating, toggle }` and adds `available`.

## Not ported, and why

Annotation is an explicit no-op: `available: false`, `isAnnotating: false`, `toggle` does nothing. React's `useFrameAnnotation` needs what NSH does not have:

- a bridge posted into the iframe (`createPreviewFrameHost`, `postMessage` on the frame's window) and the annotation session over it (`lib/browser/annotationSession`);
- the frame's visible rectangle from the DOM (`getBoundingClientRect`, `getComputedStyle` of each clipping parent);
- Electron's `desktop_capture_page_rect` for the page capture;
- the annotation overlay labels, the chat column's pinned state and the mobile comment composer, which only matter once a session runs.

`describePreview` (the `about:srcdoc` page reported as the file path, else `previewUrlToFilePath`) goes with it; it returns when annotation does. Porting annotation means a WebView bridge (injected script and messages through `WebViewRef`) and a native capture of the view's rectangle (`measure()`), which is its own work.

## Consumer

`components/views/files/view/useFileAssets.tsx` (React computes `canAnnotateHtmlPreview = !isMobile && htmlPreview.status === 'ready'`): its port must also require `htmlPreviewAnnotation.available`, so the annotate button is not shown in NSH.
