# Reference image preview registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ReferenceImagePreviewFixture } from "./fixtures/use-reference-image-preview";
  ["use-reference-image-preview", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-base", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-gallery", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-single", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-untitled", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-narrow", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-rtl", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-empty", ReferenceImagePreviewFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ReferenceImagePreviewFixture } from "./use-reference-image-preview";
  ["use-reference-image-preview", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-base", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-gallery", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-single", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-untitled", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-narrow", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-rtl", ReferenceImagePreviewFixture],
  ["use-reference-image-preview-empty", ReferenceImagePreviewFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/references/useReferenceImagePreview.tsx": {
      "module": "src/ui/use-reference-image-preview.tsx",
      "exports": {},
      "values": {
        "imageGalleryAt": "imageGalleryAt",
        "useReferenceImagePreview": {
          "name": "useReferenceImagePreview",
          "setup": "useReferenceImagePreview()"
        }
      },
      "hand": true
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Reference image preview | `packages/ui/src/components/references/useReferenceImagePreview.tsx` | `src/ui/use-reference-image-preview.tsx`: ordered gallery of loaded Markdown pictures, native Escape binding, and the shared tool output viewer | The caller supplies the clicked picture and the current reference's rendered pictures in place of DOM traversal, and `isMobile` in place of browser device detection. The bundled viewer mounts on the first eligible press without web chunk recovery or Suspense. |
```

## Lifted props

- `isMobile?: boolean` supplies `useDeviceInfo().isMobile` from `@/lib/device`. It defaults to `false`, matching React's desktop fallback.

## Native caller contract

Pass the clicked picture and the pictures currently rendered in that reference, in page order, to `onClick(target, scope)`. Use the same record for the target and its scope entry. Supply the loader's `complete` and `naturalWidth` values, and leave linked images on their normal link action. `onClick` returns whether the preview accepted the press. Render `viewer()` in a reactive JSX expression; `isOpen()` is available to an enclosing modal that needs to defer dismissal.

## Fixture capture

Each registered suffix selects a fixture state. Capture the narrow state at a 390-point viewport to exercise the mobile viewer as well as the narrower article.

Both fixtures also accept the `use-reference-image-preview-pending` state. It leaves the picture unpreviewable until the source is set; React loads a real `srcset` candidate and NSH supplies that resolved image and its dimensions to the hook. The layout test requires each reference node, and the unit tests assert gallery order, selected index, `currentSrc`, and all excluded targets from the React tests.

## Needs from other units

- `tool-output-dialog` is not landed in the base. The hook imports its default `ToolOutputDialog` and passes `popup`, `onOpenChange` and `isMobile`. The image branch owns the overlay rendering, navigation, direction, and load or retry UI.
