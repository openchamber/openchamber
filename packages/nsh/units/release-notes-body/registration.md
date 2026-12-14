# release-notes-body registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ReleaseNotesBodyFixture } from "./fixtures/release-notes-body";
  ["release-notes-body", ReleaseNotesBodyFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReleaseNotesBodyFixture } from "./release-notes-body";
  ["release-notes-body", ReleaseNotesBodyFixture],
```

### packages/nsh/ui-units.json

```json
    "components/update/ReleaseNotesBody.tsx": {
      "module": "src/ui/release-notes-body.tsx",
      "exports": {
        "ReleaseNotesBody": "ReleaseNotesBody"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Release notes body | `update/ReleaseNotesBody.tsx` | `src/ui/release-notes-body.tsx`: the title, the intro and each group as Markdown with @mentions linked to GitHub, three bullets per group then Show N more / Show less, folded notes showing the first group and the other groups' counts until Show all | The links' color and underline override (`[&_a]:` selectors) and opening links outside through the click capture are the Markdown renderer's (NSH has no descendant selectors or click capture); `linkReleaseNoteMentions` (`releaseNotes.ts`, not admitted: it fetches) is the unit's one-line copy |
```

## Lifted props

None.

## Needs from other units

- `markdown-renderer`: `SimpleMarkdownRenderer` (`content`, `disableLinkSafety`, `enableFileReferences`) opening links outside the app (React's `openExternalUrl`), with the primary-base link color the release notes use.
- Shared modules: admit the pure part of `components/update/releaseNotes.ts` (`linkReleaseNoteMentions`).
