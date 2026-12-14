# composer-context-rows registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ComposerContextRowsFixture } from "./fixtures/composer-context-rows";
```

```tsx
  ["composer-context-rows", ComposerContextRowsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ComposerContextRowsFixture } from "./composer-context-rows";
```

```ts
  ["composer-context-rows", ComposerContextRowsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/ComposerContextRows.tsx": {
      "module": "src/ui/composer-context-rows.tsx",
      "exports": {
        "ComposerContextRows": "ComposerContextRows"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "chat-1",
  "code-sslash",
  "terminal",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs` from `names.json`; the lines it adds:

```ts
import icon_chat_1 from "./chat-1.svg";
import icon_code_sslash from "./code-sslash.svg";
import icon_terminal from "./terminal.svg";
```

```ts
  "chat-1": icon_chat_1,
  "code-sslash": icon_code_sslash,
  "terminal": icon_terminal,
```

## packages/nsh/DOCUMENTATION.md

```md
| Composer context rows | `chat/composer/ui/ComposerContextRows.tsx` (folding is the shared `contextRowFold.ts`) | `src/ui/composer-context-rows.tsx`: one row per inline comment draft (diff, file, file quote, terminal, chat quote, browser annotation, PR comment and check), four shown and the rest behind `+N more`, a row opens in place with its quote, screenshot and comment editor, a composing draft opens with its editor while the surface is active, remove, reveal in the source message, open the commented file, the phone layout | The stores and hooks it reads are lifted props (see the unit's `registration.md`); the outside press that closes an open row is a focus leaving the list (NSH has no document pointer events); `onPointerDown` keeping the editor's focus; `title` hover tooltips on the snippet and title; `useRevealOnOpen`'s `scrollIntoView` of the editor; `dir="auto"` on quotes (NSH takes a paragraph's direction from its first strong character); `40vh` is 40 % of `windowSize()` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `drafts` | `useInlineCommentDraftStore` drafts under `getInlineCommentDraftKey(getRuntimeKey(), target.directory, target.sessionKey)` (`stores/useInlineCommentDraftStore.ts`); also what `onComposeFinish` reads instead of `getState().getDrafts(target)` |
| `updateDraft`, `removeDraft` | `useInlineCommentDraftStore.updateDraft` / `.removeDraft`; absent, an update reports no room and a remove does nothing |
| `attachedFiles`, `removeAttachedFile` | `useInputStore` `attachedFiles` / `removeAttachedFile` (`sync/input-store.ts`) |
| `quoteHighlights` | `useChatQuoteHighlightApi()` (`components/chat/hooks/chatQuoteHighlightStore.ts`) |
| `legacyQuoteAnchor` | `legacyChatQuoteAnchor` (`lib/chatQuoteAnchor.ts`, kept out because its graph imports streamdown); absent, a chat quote without a stored anchor publishes no mark and has no reveal |
| `mobileComment` | `useMobileCommentComposerController()` (`components/chat/composer/comment/MobileCommentComposerContext.ts`) |
| `openCommentSource` | `useOpenCommentSource(directory)` `canOpen` / `open` (`components/comments/useOpenCommentSource.ts`); absent, nothing opens |
| `changeRequestTermOf` | `useSourceControlDescriptorOf()(provider).terminology.changeRequest` (`lib/source-control/providers/registry.ts`); absent, `pullRequest` |
| `fileWithOrigin` | `fileWithDiffCommentOrigin` (`lib/diffCommentOrigin.ts`, its graph reaches `lib/desktop.ts`); absent, the file name alone |
| `createImagePaste` | `useCommentImagePaste()` per row (`components/comments/useCommentImagePaste.ts`); absent, a paste that keeps no images |

`opensDiff` (`components/comments/useOpenCommentSource.ts`) is a one-line predicate on the draft's origin, written in the unit, since its module is not admitted.

## Needs from other units

- `comment-text-editor`: `CommentTextEditor` with `value`, `onChange`, `onSubmit`, `onCancel`, `enterSubmits`, `imagePaste`, `placeholder`, `accessibilityLabel` (React's `aria-label`) and `class`.
- `file-type-icon`: `FileTypeIcon` with `filePath` and `class`.
- `attachment-citation-chips`: `withAttachmentChips(text, filenames, keyPrefix)` returning `string | JSX.Element` parts, as React's returns `string | ReactElement`.
