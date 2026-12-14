### packages/nsh/harness/Harness.tsx

```tsx
import { BinaryArtifactFixture } from "./fixtures/binary-artifact";
  ["binary-artifact", BinaryArtifactFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { BinaryArtifactFixture } from "./binary-artifact";
  ["binary-artifact", BinaryArtifactFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/files/previews/BinaryArtifact.tsx": {
      "module": "src/ui/binary-artifact.tsx",
      "exports": {
        "BinaryArtifact": "BinaryArtifact"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Binary artifact | `views/files/previews/BinaryArtifact.tsx` | `src/ui/binary-artifact.tsx`: file icon, optional type and size, localized fallback or caller description, and caller-supplied actions | None. The caller supplies downloads and desktop actions through `download`, as in React. |
```

### Lifted props

None. `getFileExtension` and `formatArtifactSize` are admitted shared modules.

### Needs from other units

`file-type-icon` (W5) supplies `FileTypeIcon` with `filePath` and `className`, including the `size-10` override.
