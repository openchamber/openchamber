# reference-comments-section registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ReferenceCommentsSectionFixture } from "./fixtures/reference-comments-section";
```

```tsx
  ["reference-comments-section", ReferenceCommentsSectionFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReferenceCommentsSectionFixture } from "./reference-comments-section";
```

```ts
  ["reference-comments-section", ReferenceCommentsSectionFixture],
```

### packages/nsh/ui-units.json

```json
    "components/references/ReferenceCommentsSection.tsx": {
      "module": "src/ui/reference-comments-section.tsx",
      "exports": {
        "ReferenceCommentsSection": "ReferenceCommentsSection"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "attachment-2",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_attachment_2 from "./attachment-2.svg";
```

```ts
  "attachment-2": icon_attachment_2,
```

### packages/nsh/DOCUMENTATION.md

```md
| Reference comments section | `references/ReferenceCommentsSection.tsx` | `src/ui/reference-comments-section.tsx`: the Comments or Activity heading, the activity filter (All, Comments, Unresolved, Resolved with their counts; the trigger names the filter and its count) shown only for a ready, non-empty list whose threads were read, the "latest N of M" note, attach all (every visible comment and its replies), the threads-unavailable note (a picked thread filter falls back to everything), and the body: the load error, the pending spinner (idle or loading), no comments, no match for the filter, or the timeline (newest first when asked) | `DropdownMenuRadioItem` takes a label only, so an option's count is part of its label (`Resolved 1`), where React draws it as a second, muted span. All behaviour of `ReferenceCommentsSection.threads.test.tsx` is ported |
```

## Lifted props

None.

## Needs from other units

- `reference-comments` (`./reference-comments`): `ReferenceComments` (`entries`, `now`, `onAttachComment`, `threadActions`, `commentActions`) and the `ReferenceThreadActions`, `ScopedCommentActions` types.
- `dropdown-menu` (landed): `DropdownMenuRadioItem` needs a trailing slot (React's muted count beside the label).
