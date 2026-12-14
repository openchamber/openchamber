# parts-user-text-part registration

The codemod could not draft this unit (a `React.memo` default export, named `user-text-part` by the codemod); it was written by hand and registered nowhere, so every line below is new.

## packages/nsh/harness/Harness.tsx

```tsx
import { PartsUserTextPartFixture } from "./fixtures/parts-user-text-part";
  ["parts-user-text-part", PartsUserTextPartFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PartsUserTextPartFixture } from "./parts-user-text-part";
  ["parts-user-text-part", PartsUserTextPartFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/UserTextPart.tsx": {
      "module": "src/ui/parts-user-text-part.tsx",
      "exports": {
        "default": "default"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| UserTextPart (default export) | `components/chat/message/parts/UserTextPart.tsx` | `src/ui/parts-user-text-part.tsx` | Plain and markdown rendering follow `useUIStore`'s `userMessageRenderingMode` and `collapsibleUserMessages`, as React. The two-line clamp is a 48 pt (two 24 pt lines) maximum height with the truncation measured from the text's laid-out height (React's `line-clamp-2` with `ResizeObserver`/`MutationObserver`); a press on a truncated message expands it. A skill token is a chip view, the agent mention a pressable text that opens its docs URL with `openUrl`. Terminal contexts are `Collapsible`s (React's `<details>`). `[unicode-bidi:plaintext]` becomes `writingDirection: "auto"`; the chip's `[unicode-bidi:isolate]` and `dir="ltr"` become `direction: "ltr"`; `1.1em` icon sizes are 15 pt (1.1 × 14). Selection-aware presses (`hasTextSelectionInside`) and the keyboard opening of a cited attachment have no counterpart: citation chips handle their own presses. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `contextPayload` | `readContextPart(part)` of `lib/messages/contextParts` (not shared); present: the part renders as `UserContextPart` |
| `skills` | `useSkillsStore((s) => s.skills)` of `stores/useSkillsStore` (name and path) |
| `effectiveDirectory` | `useEffectiveDirectory()` of `hooks/useEffectiveDirectory` |
| `skillTokenPattern`, `prepareUserMarkdownContent` | `SKILL_TOKEN_PATTERN` and `prepareUserMarkdownContent` of `components/chat/message/parts/userTextPartContent` (not shared); absent: no skill chips in plain text, the markdown content unprepared |
| `appOwnOrigins` | `appOwnOrigins()` of `lib/router/appOrigins` |
| `attachmentIconId`, `isOpenableAttachment`, `onOpenAttachment` | `getFileTypeIconHref` (`lib/fileTypeIcons`) with the theme variant, and `collectOpenableAttachmentNames`/`resolveAttachmentOpenTarget` (`lib/messages/attachmentPreview`) with `useOpenAttachment` |
| `onOpenSkillSettings` | `openSkillSettings(name, directory)` of `components/sections/skills/openSkillSettings` |
| `guestLinks` | `useGuestLinkRules()` of `lib/guests/links`, passed to the markdown renderer |

## Needs from other units

- `markdown-renderer` (not written yet): `SimpleMarkdownRenderer` with React's props (`className` is not passed: its `[&_.markdown-content>*:first-child]:mt-0` child selectors have no counterpart).
- `parts-user-context-part` (not written yet): default export `UserContextPart` with `payload`, `attachmentFilenames`, `collapsed`, `onExpand`.
- `attachment-citation-chips`, `session-mention-chips`, `reference-link-chips`, `plain-text-line-direction` (not written yet): `glueChipPunctuation`, `withAttachmentChips`, `InlineTextNode`; `SessionMentionChipsContext`, `withSessionMentionChips`, `SessionMentionChips`; `ReferenceLinkChipsContext`, `withReferenceLinkChips`, `ReferenceLinkChips`; `withLineDirectionMarks`, with React's names and signatures (nodes are strings or JSX elements).
