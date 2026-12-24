# repository-rows: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { RepositoryRowsFixture } from "./fixtures/repository-rows";
```

```tsx
  ["repository-rows", RepositoryRowsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { RepositoryRowsFixture } from "./repository-rows";
```

```ts
  ["repository-rows", RepositoryRowsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/git/RepositoryRows.tsx": {
      "module": "src/ui/repository-rows.tsx",
      "exports": {
        "RepositoryRow": "RepositoryRow",
        "RepositoryPickList": "RepositoryPickList",
        "RepositoryListEnd": "RepositoryListEnd"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "git-repository",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_git_repository from "./git-repository.svg";
```

```ts
  "git-repository": icon_git_repository,
```

`src/ui/icons/git-repository.svg` is committed (also registered by `add-catalog-dialog`; add it once).

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| repository-rows | `components/views/git/RepositoryRows.tsx` | `src/ui/repository-rows.tsx` | A row's block size `calc(max(1lh, 1rem) + 0.5rem)` at 12.5/18 is `h-[26px]`. `[@media(hover:hover)]` is a desktop idiom (`platform.idiom`): there the stage-all button sits over the count at the row's end and shows on hover or focus, as React does; on touch it stays in the row. `group-has-[:focus-visible]` is `group-focus-within`. `title` and `data-row-tooltip` are `TooltipContent`s; `dir="ltr"` on names and branches is `writingDirection: "ltr"`; the active row's `aria-current` is `accessibilityState.selected` on its pick button. `RepositoryPickList`'s `overflow-y-auto` box is a `Scroll` with `flex-auto`: under a parent without a set height CSS sizes `flex-1` by its content, while NSH starts it from 0. |
```

## Lifted props

None.

## Needs from other units

- `file-tree-row-parts` (not written yet): `FileTreeChevron` with React's props.

## Fix pass

- New states in both fixtures: `repo-row-shown-count` (React's `shownCount` over the file count, singular), `repo-row-no-branch`, `repo-list-only-clean` (plural fold without others, a behind-only clean repository with a translated name), `repo-list-one-more` (singular "more" fold), `repo-list-empty`, `repo-list-rtl`, and `repo-end` (the exported `RepositoryListEnd` on its own; React draws it as a fragment, so its parts carry the test IDs and the state has no root).
- interactions.json: opening the folds by press and by Return, hover on the pick button, the unread retry and a row, focus on a toggle.
- Behavior test: accessibility names (were read from a `label` field the test API does not have), the shown count, the four fold wordings, the empty listing, the fold's expanded state and the clean row's activation, Return and Space on the fold, the list end alone; the layout comparison must compare at least one node.
- No React tests exist for this module.
