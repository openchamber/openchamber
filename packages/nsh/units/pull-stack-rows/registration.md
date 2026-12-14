# Pull stack rows registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { PullStackRowsFixture } from "./fixtures/pull-stack-rows";
  ["pull-stack-rows", PullStackRowsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { PullStackRowsFixture } from "./pull-stack-rows";
  ["pull-stack-rows", PullStackRowsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/references/PullStackRows.tsx": {
      "module": "src/ui/pull-stack-rows.tsx",
      "exports": {
        "PullStackRows": "PullStackRows"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "git-close-pull-request",
  "git-pr-draft",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_git_close_pull_request from "./git-close-pull-request.svg";
import icon_git_pr_draft from "./git-pr-draft.svg";
  "git-close-pull-request": icon_git_close_pull_request,
  "git-pr-draft": icon_git_pr_draft,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Pull stack rows | `components/references/PullStackRows.tsx` | `src/ui/pull-stack-rows.tsx`: stack in reverse layer order, current layer, buttons for other layers when the caller provides `onOpen`, and the base branch | NSH has no `listitem` role or HTML button `type`. Native title hints use the platform tooltip. An icon outside the native catalog falls back to the pull request glyph; all looks from the preview are in the catalog. No colocated React tests. |
```

## Lifted props

None. `testID` is the native test selector. `REFERENCE_META_TEXT` comes from the admitted `components/references/referencePickerItems.ts` module.

## Needs from other units

None.

## Verification

Both fixtures cover the caller-supplied current icon and literal color, and a current-layer change which turns the previous current row into a button. The native assertions check the exact layer object delivered to `onOpen` and require each paired reference row.
