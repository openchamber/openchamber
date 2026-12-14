# file-type-icon registration

### packages/nsh/harness/Harness.tsx

```tsx
import { FileTypeIconFixture } from "./fixtures/file-type-icon";
```

```tsx
  ["file-type-icon", FileTypeIconFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { FileTypeIconFixture } from "./file-type-icon";
```

```ts
  ["file-type-icon", FileTypeIconFixture],
```

### packages/nsh/ui-units.json

```json
    "components/icons/FileTypeIcon.tsx": {
      "module": "src/ui/file-type-icon.tsx",
      "exports": {
        "FileTypeIcon": "FileTypeIcon"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| File type icon | `icons/FileTypeIcon.tsx` | `src/ui/file-type-icon.tsx`: a 16-point decorative image (hidden from assistive technologies, `flex-shrink-0`, resized by `class`), the source the resolver picked for the theme variant as `iconSrc`, the document icon without one | The resolver (`lib/fileTypeIcons.ts`: file name, language and extension maps, the `_light` variant, the sprite and its lazy mounting) is not admitted: it reads the sprite through the DOM and `?url`, so the drawn source is the lifted `iconSrc`. `lib/fileTypeIcons.test.ts` tests that resolver and its sprite mounting and carries over with its admission; the unit's tests check the box, the fallback, decoration and a failed asset |
```

## Lifted props

- The common types are copied to `src/ui/svg/file-types/`, since the bundler refuses a file outside `packages/nsh`.
- `iconSrc?: string | ImageAsset` stands for `lib/fileTypeIcons.ts` `getFileTypeIconHref(filePath, { extension, themeVariant })` with the variant from `contexts/useThemeSystem.ts` (`useOptionalThemeSystem`): the drawable source of the symbol it resolves (`#typescript`, `#bun_light`, ...), one file of `packages/ui/src/assets/icons/file-types/<id>.svg`. Absent, the unit draws `document.svg`, the resolver's fallback (`#document`; `#document_light` is a `<use>` of it).

## Needs from other units

- An admitted multiplatform resolver for file-type icons (`lib/fileTypeIcons.ts` split into the pure id resolution and an NSH asset table of the 1,091 SVGs) before consumer ports pass `iconSrc`; until then every consumer draws the document icon.
