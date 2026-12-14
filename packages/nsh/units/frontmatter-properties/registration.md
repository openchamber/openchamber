## `packages/nsh/harness/Harness.tsx`

```tsx
import { FrontmatterPropertiesFixture } from "./fixtures/frontmatter-properties";
  ["frontmatter-properties", FrontmatterPropertiesFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { FrontmatterPropertiesFixture } from "./frontmatter-properties";
  ["frontmatter-properties", FrontmatterPropertiesFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/markdown/FrontmatterProperties.tsx": {
      "module": "src/ui/frontmatter-properties.tsx",
      "exports": {
        "FrontmatterProperties": "FrontmatterProperties"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Frontmatter properties | `chat/markdown/FrontmatterProperties.tsx` | `src/ui/frontmatter-properties.tsx`: parsed properties, wrapping list chips, and the raw fallback | NSH exposes the description list as a list with readable key and value text; it has no term or definition roles. `frontmatter.test.ts` exercises parsing and the Markdown body, which belong to the caller. The unit test covers how the parsed values render. |
```

## Lifted props

None. `frontmatter` keeps the React prop type and is a type-only import.

## Needs from other units

None.
