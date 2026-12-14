## packages/nsh/harness/Harness.tsx

```tsx
import { ContextFileTabDraftsFixture } from "./fixtures/use-context-file-tab-drafts";
  ["use-context-file-tab-drafts", ContextFileTabDraftsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ContextFileTabDraftsFixture } from "./use-context-file-tab-drafts";
  ["use-context-file-tab-drafts", ContextFileTabDraftsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/useContextFileTabDrafts.tsx": {
      "module": "src/ui/use-context-file-tab-drafts.tsx",
      "exports": {
        "useContextFileTabDrafts": "useContextFileTabDrafts"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Context file tab drafts | `layout/useContextFileTabDrafts.tsx` | `src/ui/use-context-file-tab-drafts.tsx`: unsaved file mark and grouped tab close | Draft lookup and save-before-close come from the caller because `lib/fileDrafts.ts` is not admitted for direct NSH imports. |
```

## Lifted props

- `hasFileDraft(path)` stands for `useFileDraftsStore` and `fileDraftKey` from `@/lib/fileDrafts`. The caller supplies a reactive lookup using the current runtime's path identity. Without it, the hook shows no mark.
- `closeFilesKeepingDrafts(paths, close)` stands for `closeFilesKeepingDrafts` from `@/lib/fileDrafts`. The caller owns auto-save, confirmation, and whether to run the deferred `close`. Without a guard, the hook closes immediately when there are no selected file paths or the draft lookup confirms that they are clean. A close that could discard a draft needs the caller's guard.

Call the hook from a computed scope if the directory or tab list can change after mount. Call `unsavedMark(tab)` inside a reactive render expression to follow draft changes.
