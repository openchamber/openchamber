# Attachment citation chips registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AttachmentCitationChipsFixture } from "./fixtures/attachment-citation-chips";
  ["attachment-citation-chips", AttachmentCitationChipsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { AttachmentCitationChipsFixture } from "./attachment-citation-chips";
  ["attachment-citation-chips", AttachmentCitationChipsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/attachmentCitationChips.tsx": {
      "module": "src/ui/attachment-citation-chips.tsx",
      "exports": {},
      "values": {
        "withAttachmentChips": "withAttachmentChips",
        "glueChipPunctuation": "glueChipPunctuation",
        "joinChipPunctuation": "joinChipPunctuation",
        "InlineTextNode": "InlineTextNode"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Attachment citation chips | `components/chat/message/parts/attachmentCitationChips.tsx` | `src/ui/attachment-citation-chips.tsx`: inline file labels and buttons, punctuation grouping, and attachment activation by filename | The caller supplies citation ranges and handles opening. NSH replaces the DOM data attribute and browser title with a press callback and a native hover hint. |
```

## Lifted props

- `attachmentCitationRanges` carries the result of `findAttachmentCitationRanges` from `packages/ui/src/components/chat/attachmentCitations.ts`. Pass its ordered offsets for this exact text. When omitted or empty, the helper returns the original text verbatim.
- `onOpenAttachment` replaces the `data-attachment-open` delegation in `packages/ui/src/components/chat/message/parts/UserTextPart.tsx`. It receives the displayed filename and the native press event. `isOpenable` still determines which chips are buttons. With no handler, activating one has no side effect.
- `fontSize` supplies the surrounding paragraph's font size for the relative dimensions in `packages/ui/src/lib/messages/inlineMessageLinks.ts`. It defaults to 16 pt.

## Needs from other units

- `src/ui/file-type-icon.tsx` from W5 must export `FileTypeIcon` with `filePath` and `className`, honoring the size override and keeping the decorative icon out of the accessibility tree.

## Activation and focus

Click, tap, Enter, and Space activate a button once and pass its filename to the caller. Tab moves between openable citations in reading order. Keyboard focus adds the shared focus fill. Pointer hover changes only the button border. Both labels and buttons expose their full filename on pointer hover. A citation whose attachment cannot open stays a text label and never enters the tab order. There is no selected state or in-chip loading or error UI.
