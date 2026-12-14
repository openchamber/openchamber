# collapsed-body registration

## packages/nsh/harness/Harness.tsx

```
import { CollapsedBodyFixture } from "./fixtures/collapsed-body";
  ["collapsed-body", CollapsedBodyFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { CollapsedBodyFixture } from "./collapsed-body";
  ["collapsed-body", CollapsedBodyFixture],
```

## packages/nsh/ui-units.json

```json
    "components/references/CollapsedBody.tsx": {
      "module": "src/ui/collapsed-body.tsx",
      "exports": {
        "CollapsedBody": "CollapsedBody",
        "ReferenceBody": "ReferenceBody"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Collapsed reference body | `references/CollapsedBody.tsx` | `src/ui/collapsed-body.tsx`: `CollapsedBody` clips at `min(13rem, 60vh)` with a 2.5rem fade while the content overflows (measured from the content's layout), Expand / Collapse; `ReferenceBody` on the ported `markdown-renderer` | Taking links below the cut out of the tab order (`hideFromTabOrder`) has no NSH counterpart: NSH gives a unit no way to change a child's focusability by position. `aria-expanded` on the control is not set (the landed `Button` has no expanded state). The fade's `calc(100% - 2.5rem)` stop is computed in points from the clip's height |
```

## Lifted props

On `ReferenceBody`:

- `rewrite?: (content) => string` — `ReferenceMarkdownRewriteContext` (`./projectUploads`, not admitted). Absent: the content as it is.
- `repositoryLinks?`, `directory?` — `ReferenceLinksContext` (`./referenceLinks`, not admitted). Absent: none.
- `emojiShortcodes?` — `useEmojiShortcodes(shown)` (`lib/emoji/shortcodes`, not admitted). Absent: none.

## Needs from other units

- `markdown-renderer` (not written yet): `SimpleMarkdownRenderer` with React's props (`content`, `class`, `enableFileReferences`, `allowRawHtml`, `singleTilde`, `repositoryLinks`, `emojiShortcodes`, `directory`, `hostsDiagramPreview`, `testID`).
- `button` (`src/ui/button.tsx`): an expanded state (`aria-expanded`) for disclosure controls.
