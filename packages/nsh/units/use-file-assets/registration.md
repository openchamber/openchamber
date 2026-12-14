# use-file-assets registration

`useFileAssets` is a hook that returns JSX (codemod: cannot), written by hand as a React-style hook for the NSH hooks layer: a caller runs it under `useHook(() => useFileAssets(...))`. It returns the same names as React. Each fixture state is its own fixture unit, picked from `host.params.unit` in NSH and the page's `unit` query parameter in React. The NSH fixture also reads `host.params.desktop` and `host.params.failDownload` for behavior tests React cannot reach (the reference page is not an Electron shell).

## packages/nsh/harness/Harness.tsx

```
import { UseFileAssetsFixture } from "./fixtures/use-file-assets";
  ["use-file-assets", UseFileAssetsFixture],
  ["use-file-assets-no-download", UseFileAssetsFixture],
  ["use-file-assets-no-file", UseFileAssetsFixture],
  ["use-file-assets-narrow", UseFileAssetsFixture],
  ["use-file-assets-rtl", UseFileAssetsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { UseFileAssetsFixture } from "./use-file-assets";
  ["use-file-assets", UseFileAssetsFixture],
  ["use-file-assets-no-download", UseFileAssetsFixture],
  ["use-file-assets-no-file", UseFileAssetsFixture],
  ["use-file-assets-narrow", UseFileAssetsFixture],
  ["use-file-assets-rtl", UseFileAssetsFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "download",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_download from "./download.svg";
  "download": icon_download,
```

## packages/nsh/ui-units.json

```json
    "components/views/files/view/useFileAssets.tsx": {
      "module": "src/ui/use-file-assets.tsx",
      "exports": {
        "useFileAssets": "useFileAssets"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| File assets hook | `views/files/view/useFileAssets.tsx` | `src/ui/use-file-assets.tsx`: `useFileAssets` for the hooks layer, the same returned names; the download and open-in-default-app buttons with their tooltips and failure toasts; raw reads for canvas, office and data previews; document export; saving office bytes with a git refresh | Every packages/ui module it calls that is not admitted comes through `host` (below). `htmlPreviewFrameRef` holds no iframe (NSH has none). `AbortSignal.timeout` / `AbortSignal.any` are a local timer signal. Without `uploadFile`, export hands the bytes to `host.saveDownload` instead of clicking a DOM link. `console.error` on a failed download is dropped; the toast stays |
```

## Lifted props

All on the new optional `host` argument (`FileAssetsHost`); without one the hook behaves as a runtime with none of these features.

- `useTableDelimiter` — `./useTableDelimiter` (not admitted). Absent: `,`.
- `isRelayModeActive` — `@/lib/relay/runtime-tunnel`. Absent: false.
- `runtimeAssetsNeedFetch` — `@/lib/runtime-asset`. Absent: false.
- `useHtmlPreviewUrl` — `../useHtmlPreviewUrl`. Absent: `{ status: "idle" }`.
- `useHtmlPreviewAnnotation` — `../useHtmlPreviewAnnotation`. Absent: not annotating, `toggle` does nothing.
- `useRawAssetUrl` — `../useRawAssetUrl`. Absent: empty `src`, not loading.
- `runtimeFetch` — `@/lib/runtime-fetch`. Absent: raw reads fail with "Could not read file".
- `readAssetBlob` — `@/lib/runtime-asset`. Absent: `response.blob()` without the size cap.
- `desktopLocalOriginActive`, `openDesktopPath` — `@/lib/desktop`. Absent: no open-in-default-app button.
- `isPathWithinRoot`, `getDisplayPath` — `./fileViewPaths`; `requestGitRefresh` — `@/lib/sessionEvents`. Absent: no git refresh after saving office bytes.
- `loadDocumentExport` — `../previews/documentExport` (DOM printing, docx/xlsx writers). Absent: export does nothing.
- `saveDownload` — the DOM link download when the runtime has no `uploadFile`. Absent: nothing.

## Needs from other units

None. The returned buttons carry no test id (React's have none either), so tests find them by their label and the tooltip hover is played on the row.
