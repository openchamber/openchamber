# file-attachment registration

## packages/nsh/harness/Harness.tsx

```tsx
import { FileAttachmentFixture } from "./fixtures/file-attachment";
```

```tsx
  ["file-attachment", FileAttachmentFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { FileAttachmentFixture } from "./file-attachment";
```

```ts
  ["file-attachment", FileAttachmentFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/FileAttachment.tsx": {
      "module": "src/ui/file-attachment.tsx",
      "exports": {
        "ActiveEditorFileSuggestion": "ActiveEditorFileSuggestion",
        "MessageFilesDisplay": "MessageFilesDisplay"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "attachment-2",
  "file",
  "file-image",
  "file-pdf",
  "linear",
  "pushpin-2",
  "record-circle",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_attachment_2 from "./attachment-2.svg";
import icon_file from "./file.svg";
import icon_file_image from "./file-image.svg";
import icon_file_pdf from "./file-pdf.svg";
import icon_linear from "./linear.svg";
import icon_pushpin_2 from "./pushpin-2.svg";
import icon_record_circle from "./record-circle.svg";
```

```ts
  "attachment-2": icon_attachment_2,
  "file": icon_file,
  "file-image": icon_file_image,
  "file-pdf": icon_file_pdf,
  "linear": icon_linear,
  "pushpin-2": icon_pushpin_2,
  "record-circle": icon_record_circle,
```

## packages/nsh/theme/derived.json

Before `"tile-inset"`, then `node theme/codegen.mjs`:

```json
    "oc-tile-hover": {
      "light": "color-mix(in srgb, var(--foreground) 7%, transparent)",
      "dark": "color-mix(in srgb, var(--foreground) 5.5%, transparent)"
    },
```

`.oc-tile.oc-tile-hover:hover` in `design-system.css` (`--oc-tile-hover-tone`).

## packages/nsh/DOCUMENTATION.md

```md
| File attachment | `chat/FileAttachment.tsx` | `src/ui/file-attachment.tsx`: `ActiveEditorFileSuggestion` (pin the editor's selection, add the editor's file, each with its tooltip) and `MessageFilesDisplay` (the grid of image, issue-link, diagram and file chips, and the compact strip of tiles with name, kind and size, disabled when nothing opens) | The store, runtime and opener reads are props (`units/file-attachment/registration.md`); `StatusImage`'s `blob` and `lazy` (the ported image takes a URL and loads it); the tile name's `line-clamp-2` is a 32 pt height cap; `snap-x snap-mandatory` (NSH scroll has no snapping); the popup trigger element `onShowPopup` passes in React (no DOM element to anchor to); the module's private `ImageGallery`, which nothing renders. `FileAttachment.test.tsx`'s popup payloads come from `lib/messages/attachmentPreview` and `useOpenAttachment`, which are not shared; their intent (a chip opens its popup, compact too, a pdf and an image open, a file attached by path opens that file) is in `tests/ui/file-attachment.test.tsx` against the lifted props |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `ActiveEditorFileSuggestion` `activeEditorFile`, `attachedFiles`, `addVSCodeFileAttachment`, `addVSCodeSelectionAttachment` | `useInputStore` (`@/sync/input-store`): the editor file, the attached files and the two actions; the selection action takes `{ filename, text }` instead of a `File`. Absent: no editor file, so nothing shows |
| `ActiveEditorFileSuggestion` `isVSCodeRuntime` | `useRuntimeAPIs().runtime.isVSCode` (`@/hooks/useRuntimeAPIs`). Absent: false, so nothing shows, as outside VS Code |
| `ActiveEditorFileSuggestion` `onError` | `toast.error` (`@/components/ui`) |
| `MessageFilesDisplay` `describeAttachment` (`(file, files) => { name, issueLinkKind, issueProvider, trackerProvider, openTarget, diagramPath, popup }`) | `attachmentTileName`, `attachmentDiagramPath`, `attachmentTilePopup` (`components/chat/messageAttachmentGrid.ts`), `getIssueLinkKind`, `getRepositoryIssueLinkProvider`, `getTrackerItemLinkProvider`, `resolveAttachmentOpenTarget` (`@/lib/messages/attachmentPreview`) and `useSourceControlProvider` (`@/lib/source-control/providers/registry`). Absent: the file's base name, no issue kind, nothing to open |
| `MessageFilesDisplay` `openAttachment` | `useOpenAttachment(onShowPopup)` (`components/chat/message/useOpenAttachment.ts`). Absent: a popup target goes to `onShowPopup`, others do nothing |
| `MessageFilesDisplay` `openContextFile` | `useDirectoryStore` current directory and `useUIStore.openContextFile` |

## Needs from other units

- `file-type-icon`: `FileTypeIcon` with `filePath`, `extension` and a class.
- `provider-icon`: `ProviderIcon` with `descriptor` and a class.
- `status-image`: `blob` (an inline image) and `lazy`.
