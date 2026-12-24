# review-submit-button registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ReviewSubmitFormFixture } from "./fixtures/review-submit-button";
```

```tsx
  ["review-submit-button", ReviewSubmitFormFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReviewSubmitFormFixture } from "./review-submit-button";
```

```ts
  ["review-submit-button", ReviewSubmitFormFixture],
```

## packages/nsh/ui-units.json

```json
    "components/review/ReviewSubmitButton.tsx": {
      "module": "src/ui/review-submit-button.tsx",
      "exports": {
        "ReviewSubmitForm": "ReviewSubmitForm",
        "ReviewSubmitButton": "ReviewSubmitButton"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "search-eye",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_search_eye from "./search-eye.svg";
```

```ts
  "search-eye": icon_search_eye,
```

The SVG file is committed.

## packages/nsh/DOCUMENTATION.md

```md
| Review submit | `review/ReviewSubmitButton.tsx` | `src/ui/review-submit-button.tsx`: `ReviewSubmitForm` (summary field, votes on a vote host, the hint while drafts are pending, the failed-read and truncated notes, discard behind a confirmation, Request changes with a summary, Approve, Send with the draft count, a spinner on the pressed action and every action held while one runs) and `ReviewSubmitButton` (hidden on a draft-only host with nothing to send, "Review · N", a popover under the trigger aligned to its end, the overlay panel on a phone) | The provider descriptor comes from the registry (`lib/source-control/providers/registry`), as in React. React's `useDeviceInfo().isMobile` is `isMobile` of the UI store, which the phone shell sets. `reviewDraftCount` is the review's draft comment count, read from the prop. `className` and `labelClassName` are `class` and `labelClass` |
```

## Needs from other units

- `source-board-votes`: `SourceBoardVotes` with React's `labels`, `votes`, `onChange`, `disabled`.

## Fixture notes

Both fixtures seed `useSourceControlProviderRegistry` with the states' descriptors; the phone layout reads a global store and is not a state. `review-form-one` never answers its submit in either fixture, so the spinner and the held actions are compared after a press (`review-form-sending`). The React fixture tags the discard confirmation with the same ids as the NSH one.
