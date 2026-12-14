# mobile-repository-rows registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileRepositoryRowFixture } from "./fixtures/mobile-repository-rows";
```

```tsx
  ["mobile-repository-rows", MobileRepositoryRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileRepositoryRowFixture } from "./mobile-repository-rows";
```

```ts
  ["mobile-repository-rows", MobileRepositoryRowFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileRepositoryRows.tsx": {
      "module": "src/ui/mobile-repository-rows.tsx",
      "exports": {
        "MobileRepositoryRow": "MobileRepositoryRow",
        "MobileRepositoryListEnd": "MobileRepositoryListEnd"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| MobileRepositoryRow, MobileRepositoryListEnd | `apps/MobileRepositoryRows.tsx` | `src/ui/mobile-repository-rows.tsx`: a phone repository row (name, branch, sync counts, the changed file count named in words or "no changes", selected when active), and the list's end: unreadable repositories with retry, the folded clean repositories (counted toggle with chevron, revealed when opened, active one selected), the incomplete search note and the failed search with retry | `aria-current` is the `selected` accessibility state. The `data-repository-row` and `data-*` markers (DOM hooks for tests and scroll) are not ported; rows take test ids from the repository folder name instead. `dir="ltr"` names and branches are views with `direction: "ltr"`. Opening the clean group calls `reveal({ vertical: "nearest" })` on it, as React's `scrollIntoView({ block: "nearest" })` |
```

## Lifted props

None.

## Needs from other units

- `file-tree-row-parts` (not written yet): `FileTreeChevron` with `expanded`.
