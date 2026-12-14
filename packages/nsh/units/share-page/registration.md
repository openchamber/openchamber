# Shared page registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SharePageFixture } from "./fixtures/share-page";
  ["share-page", SharePageFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SharePageFixture } from "./share-page";
  ["share-page", SharePageFixture],
```

### packages/nsh/ui-units.json

```json
    "share-document/SharePage.tsx": {
      "module": "src/ui/share-page.tsx",
      "exports": { "SharePage": "SharePage" }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| share-page | `share-document/SharePage.tsx` | `src/ui/share-page.tsx` | A standalone shared page selects UI blocks, a message, or a plan. The reader's locale controls text and layout. A viewer-provided answer or a successful submit switches the page to read-only. The viewer owns the transport and theme. The native component is not a substitute for the viewer's frame sandbox or its network, storage and navigation restrictions. |
```

## Lifted props

- `answers` stands for `authoredAnswers.ts` and the matching translator passed to `planSummaryText`. It is the authored message/plan unit's adapter: reply length and serialization, sent-reply parsing, plan serialization, and sent-comment parsing. Without it the authored page has no editable controls. UI block answers use the admitted `uiBlockAnswerData` and `pageAnswerSummary`.
- The existing `subscribeLocale`, `subscribeAnswer`, and `submit` props are the boundary with the viewer. No relay request, shared document upload, share creation, or parent frame messaging is performed here. The standalone host supplies system light/dark theme and the original shared-page restrictions before mounting this unit. `showLocale` applies the viewer's locale without persisting it, so this renderer requires a standalone locale scope.

## Controls and outstanding coverage

- Message replies keep the field, disable Send while blank or sending, and display the frozen answer after submit. Plan steps expose a named Add comment button and preserve typed comments; approval sends an empty comment array. A read-only page hides all answer actions. The underlying units own the tab order, focus and keyboard handling.
- The fixtures share the three page formats, read-only and sent states, plan approval, failed message submit, an Arabic narrow page and a Ukrainian page. The behavior test checks the message and plan transport payload and the viewer's answer update. UI block submission and locale changes during editing still need integration assertions in this unit.
- `SharePage` has no direct React test file. `AuthoredSharePage.test.tsx` tests the child plan renderer; its transport payloads are also exercised by this unit's approval and feedback cases.
