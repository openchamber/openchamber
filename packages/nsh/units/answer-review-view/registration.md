## `packages/nsh/harness/Harness.tsx`

```tsx
import { AnswerReviewViewFixture } from "./fixtures/answer-review-view";
  ["answer-review-view", AnswerReviewViewFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { AnswerReviewViewFixture } from "./answer-review-view";
  ["answer-review-view", AnswerReviewViewFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/sharePages/received/AnswerReviewView.tsx": {
      "module": "src/ui/answer-review-view.tsx",
      "exports": {
        "AnswerReviewView": "AnswerReviewView"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Answer review | `chat/sharePages/received/AnswerReviewView.tsx` | `src/ui/answer-review-view.tsx`: message, plan, form and raw-data reviews with validation alerts and a technical disclosure | Native controls expose the disclosure as a button with expanded state. HTML definition-list and list-item semantics have no NSH roles. Signing, editing and disabling Send belong to `ReceivedPageFrame`. |
```

## Lifted props

None. `review` is supplied by the caller as in React. The validation limits are imported from the admitted `lib/received-pages/answerLimits.ts`.

## Needs from other units

None. The chevron uses the registered `arrow-down-s` icon.

## Fixture coverage

Both fixtures load French through their respective locale runtimes and include a right-to-left plan with mixed-direction text. React starts the open cases by setting the native `details.open` property. The fixture tags the expanded body only while it is open so the layout dump measures the same visible rows as NSH.

`ReceivedPageFrame.test.tsx` covers signing and editing in the parent. Its review display assertions are covered here by checking the whole reply, form answers, and the payload's visibility and exact text when Technical details opens. The admitted `answerReview.ts` retains the tests of normalization and payload construction.
