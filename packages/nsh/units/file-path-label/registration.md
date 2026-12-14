## `packages/nsh/harness/Harness.tsx`

```tsx
import { FilePathLabelFixture } from "./fixtures/file-path-label";
  ["file-path-label", FilePathLabelFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { FilePathLabelFixture } from "./file-path-label";
  ["file-path-label", FilePathLabelFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/files/FilePathLabel.tsx": {
      "module": "src/ui/file-path-label.tsx",
      "exports": {
        "FilePathLabel": "FilePathLabel"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| File path label | `packages/ui/src/components/views/files/FilePathLabel.tsx` | `packages/nsh/src/ui/file-path-label.tsx`: measures the pathname in the label's current font and shows the basename if it does not fit, reserving 18 px when trailing content is present | The platform draws the hover title. Chromium's native `title` has no fixture node, so hover interactions compare after pointer exit and headless tests assert the title text separately. |
```

## Lifted props

None. NSH resolves the class list directly, so the component does not import `@/lib/utils` for `cn`.
