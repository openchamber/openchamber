## `packages/nsh/harness/Harness.tsx`

```tsx
import { ReviewPushFieldsFixture } from "./fixtures/review-push-fields";
  ["review-push-fields", ReviewPushFieldsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { ReviewPushFieldsFixture } from "./review-push-fields";
  ["review-push-fields", ReviewPushFieldsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/ReviewPushFields.tsx": {
      "module": "src/ui/review-push-fields.tsx",
      "exports": {
        "ReviewPushFields": "ReviewPushFields"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Review push fields | `views/git/ReviewPushFields.tsx` | `src/ui/review-push-fields.tsx`: controlled options, Change-Id preflight notices and optional repair action | Clicking a text field caption does not focus the field because the native Input exposes no focus ref. The subject's browser title uses a native tooltip. The repair hint inherits native tooltip dismissal and focus behavior. No React tests target this component. |
```

## Lifted props

None. `preflight` and the input values and callbacks come from the React prop contract. `ChangeIdPreflight` is a type-only import.

## Reference fixture

The fixture provides a Base UI portal container inside `#fixture` so the layout dump can read the real repair tooltip. React owns the tooltip's mount and unmount in that container.

## Needs from other units

- `src/ui/input/input.tsx`: expose focus on the underlying native input so a press on its caption can focus it, as an HTML label does.
- `src/ui/tooltip.tsx`: the native tooltip follows pointer hover on macOS and iOS without opening on keyboard focus. Escape does not dismiss it. The review repair hint shares this behavior.
