# archive-artifact registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ArchiveArtifactFixture } from "./fixtures/archive-artifact";
```

```tsx
  ["archive-artifact", ArchiveArtifactFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ArchiveArtifactFixture } from "./archive-artifact";
```

```ts
  ["archive-artifact", ArchiveArtifactFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/previews/ArchiveArtifact.tsx": {
      "module": "src/ui/archive-artifact.tsx",
      "exports": {
        "ArchiveArtifact": "ArchiveArtifact"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Sorted in; `arrow-left.svg` is committed.

```json
  "arrow-left",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_left from "./arrow-left.svg";
```

```ts
  "arrow-left": icon_arrow_left,
```

## packages/nsh/DOCUMENTATION.md

```md
| Archive preview | `views/files/previews/ArchiveArtifact.tsx` | `src/ui/archive-artifact.tsx`: loading state, the binary fallback for an unreadable archive, the meta bar (file count, size, opened entry, Back), the sorted file list with type icons and sizes, a text entry in place, an image entry, a binary entry with Save file, and the too-large note over 25 MB; object URLs are revoked when the entry closes | NSH cannot import `fflate` (no package of its own and no type resolution for it), so the unzip function is a prop (Lifted props in `units/archive-artifact/registration.md`); unzipping runs synchronously, as React does under Bun. The list sorts by lowercase name, then by code point, where React uses `localeCompare` (QuickJS answers it differently). Saving an entry is a prop: there is no DOM anchor download. `typography-ui` is dropped as in React, which defines no such class |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `unzipSync?: UnzipSync` | `fflate`'s `unzipSync` (React uses `unzip`, or `unzipSync` under Bun). Absent: the archive cannot be read and the binary fallback shows |
| `downloadEntry?: (fileName: string, url: string) => void` | The anchor `download` click React makes for a binary entry. Absent: Save file does nothing |

## Needs from other units

- `binary-artifact` (`./binary-artifact`): `BinaryArtifact` with `name`, `path`, `sizeBytes`, `download`, `description`.
- `file-type-icon` (`./file-type-icon`): `FileTypeIcon` with `filePath` and `class`.
- A packages/ui module that wraps `fflate`, admitted to `shared-modules.json`, would let the port drop the `unzipSync` prop.
