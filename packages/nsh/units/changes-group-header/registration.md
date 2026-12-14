## `packages/nsh/harness/Harness.tsx`

```tsx
import { ChangesGroupHeaderFixture } from "./fixtures/changes-group-header";
  ["changes-group-header", ChangesGroupHeaderFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ChangesGroupHeaderFixture } from "./changes-group-header";
  ["changes-group-header", ChangesGroupHeaderFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/ChangesGroupHeader.tsx": {
      "module": "src/ui/changes-group-header.tsx",
      "exports": {
        "ChangesGroupHeader": "ChangesGroupHeader"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Changes group header | `packages/ui/src/components/views/git/ChangesGroupHeader.tsx` | `src/ui/changes-group-header.tsx`: stage or unstage all, expandable group heading, nested and tree layouts | CSS container units use the parent width or an explicit `treeViewportWidth` from the host. Native tooltip timing and placement follow the shared NSH tooltip. |
```

## Lifted props

None. `treeViewportWidth` is an optional layout input for hosts whose tree content is wider than its viewport. It replaces the CSS `100cqw` width in that case.
