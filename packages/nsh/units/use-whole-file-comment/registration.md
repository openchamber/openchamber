# Whole-file comments

## `packages/nsh/harness/Harness.tsx`

```tsx
import { UseWholeFileCommentFixture } from "./fixtures/use-whole-file-comment";
["use-whole-file-comment", UseWholeFileCommentFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { UseWholeFileCommentFixture } from "./use-whole-file-comment";
["use-whole-file-comment", UseWholeFileCommentFixture],
```

## `packages/nsh/ui-units.json`

```json
"components/comments/useWholeFileComment.tsx": {
  "module": "src/ui/use-whole-file-comment.tsx",
  "exports": {
    "useWholeFileComment": "useWholeFileComment"
  }
},
```

## `packages/nsh/src/ui/icons/names.json`

```json
"chat-1",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_chat_1 from "./chat-1.svg";
"chat-1": icon_chat_1,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Whole-file comments | `comments/useWholeFileComment.tsx` | `src/ui/use-whole-file-comment.tsx` | The file/diff owner supplies its controller and review result. `cards` and `editor` are native render slots. |
```

## Lifted props

- `createController` supplies the result of `useInlineCommentController`. It receives the same reactive source, origin and file label, the fixed `[0, 0]` whole-file store mapping, and an empty code excerpt. The no-target default allows typing and refuses attaching to a nonexistent composer, leaving the field and text in place. In the app it is the `InlineCommentsContext` host (`src/app/comments/inline-comments-host.ts`), which runs packages/ui's own `useInlineCommentController`; without either, Attach says to select a session.
- `review` supplies the result of `useChangeRequestReviewContext`. When absent, the hook has no reviews or review action and attaches comments to the composer.

## Needs from other units

- `inline-comment-card` supplies `InlineCommentCard`, including keyboard edit and delete actions. A card's control IDs extend its `testID` with `-edit` and `-delete`.
- `inline-comment-input` supplies `InlineCommentInput`, including its focus, Escape, Enter, attachment and review behavior. Its input and action IDs extend `testID` with `-field`, `-attach`, `-review` and `-cancel`.
- `review-cards` supplies `ReviewDraftCard` and `ReviewThreadCard`. The hook passes their React model inputs and the null excerpt used for whole-file comments.

The real React fixture seeds the inline draft store and composer address, and passes the real review context. It exercises the hook as the file/diff owner does. Rejected attachment uses the real controller with a refusing store write. The native fixture checks the range, file, source, and text passed to its controller.

`wholeFileComment.test.ts` checks which threads are whole-file threads. The native test asserts visible cards for threads whose line is null and whose outdated flag is absent or false, and absent cards for outdated and line-bound threads. It also checks the review path without line fields and that a rejected write keeps the comment.
