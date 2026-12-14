## `packages/nsh/harness/Harness.tsx`

```tsx
import { ReviewFileMarkFixture } from "./fixtures/review-file-mark";
  ["review-file-mark", ReviewFileMarkFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ReviewFileMarkFixture } from "./review-file-mark";
  ["review-file-mark", ReviewFileMarkFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/review/ReviewFileMark.tsx": {
      "module": "src/ui/review-file-mark.tsx",
      "exports": {
        "ReviewFileMark": "ReviewFileMark"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Review file mark | `review/ReviewFileMark.tsx` | `src/ui/review-file-mark.tsx` | The caller supplies the review snapshot. Native Shell has no `status` role, so the warning has a name and a polite live region. Desktop hover shows a Native Shell tooltip for the browser's `title`. |
```

## Lifted props

- `review?: Pick<ChangeRequestReview, "state" | "readFailed"> | null` carries the part of `useChangeRequestReviewContext()` from `components/review/useChangeRequestReview.ts` that the mark reads. Pass the snapshot for the current change request. Omitted or `null` gives the same empty mark as React's default context.

## Needs from other units

- `review-cards` provides `ReviewAvatar` with its React `person` prop.

## Verification notes

- No React test file targets `ReviewFileMark`. The mark has no press handler, disabled state, or tab stop. Its tooltip follows the desktop pointer; the interaction checks inspect the Native Shell hint before moving off the mark. Chromium draws the original `title` outside the fixture's DOM.
- Both fixtures use the Arabic catalog so the warning and count labels exercise real translations. Frames set direction explicitly and include a narrow row and an RTL avatar stack.
