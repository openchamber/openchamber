# authored-share-page registration

### packages/nsh/src/ui/icons/names.json

```json
  "send-plane",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_send_plane from "./send-plane.svg";
  "send-plane": icon_send_plane,
```

### packages/nsh/harness/Harness.tsx

```tsx
import { AuthoredSharePageFixture } from "./fixtures/authored-share-page";
  ["authored-share-page", AuthoredSharePageFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { AuthoredSharePageFixture } from "./authored-share-page";
  ["authored-share-page", AuthoredSharePageFixture],
```

### packages/nsh/ui-units.json

```json
    "share-document/AuthoredSharePage.tsx": {
      "module": "src/ui/authored-share-page.tsx",
      "exports": {
        "MessageSharePage": "MessageSharePage",
        "PlanSharePage": "PlanSharePage"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Authored share pages | `share-document/AuthoredSharePage.tsx` | `src/ui/authored-share-page.tsx`: `MessageSharePage` (the message as Markdown, the reply form or the sent reply) and `PlanSharePage` (numbered steps with details, a comment per step behind Add comment, send as approved or as feedback, the sent comments read-only), the busy state and the send error line | The answers' logic (`share-document/authoredAnswers.ts`) is not in shared-modules.json, so it comes in as `answers` (Lifted props); without it a page has no form, as without `send`. `rows` on the text areas has no NSH counterpart (the shared `Textarea` keeps its own minimum height); `maxLength` cuts the typed text in `onChange` |
```

## Lifted props

| Prop | Of | Stands for | Absent |
|---|---|---|---|
| `answers?: { maxReplyLength, messageAnswer, sentReply, planAnswer, sentComments }` | both pages | `MAX_REPLY_LENGTH`, `messageAnswer`, `messageAnswerSchema.safeParse(sent)`, `planAnswer(steps, comments, planSummaryText(t))`, `planAnswerSchema.safeParse(sent)` (`share-document/authoredAnswers.ts`) | The page is read-only: no form, nothing sent shown |

Absent `answers` is not what React draws (React always has the module); the module is pure and is the one thing to admit to `shared-modules.json` so the unit can import it instead. The fixture's `answers` reproduces the module: the summary is the comment flattened to one line and cut at 200 characters with an ellipsis.

## Fixture notes

`share-message-failing` sends to a sender that throws (the failure text shows under the button), `share-plan-pending` to one that never answers (the button and the steps are off while it sends); both fixtures give the same sender.

## Needs from other units

- markdown-renderer: `MarkdownContent` with React's props plus `testID`.
- textarea: `maxLength` and `rows` as React's `Textarea` takes them.
