# Diff find bar registration

## packages/nsh/harness/Harness.tsx

```tsx
import { DiffFindBarFixture } from "./fixtures/diff-find-bar";

  ["diff-find-bar", DiffFindBarFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DiffFindBarFixture } from "./diff-find-bar";

  ["diff-find-bar", DiffFindBarFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/diffFind/DiffFindBar.tsx": {
      "module": "src/ui/diff-find-bar.tsx",
      "exports": {
        "DIFF_FIND_BAR_ATTR": "DIFF_FIND_BAR_ATTR",
        "DiffFindBar": "DiffFindBar"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-down",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_down from "./arrow-down.svg";

  "arrow-down": icon_arrow_down,
```

## packages/nsh/DOCUMENTATION.md

```md
| Diff find bar | `packages/ui/src/components/views/diffFind/DiffFindBar.tsx` | `src/ui/diff-find-bar.tsx`: controlled diff search, match navigation, partial and failed reads, native input focus and selection | The DOM marker is exposed as a `nativeID`. Native input composition events guard key bindings; there is no DOM key code in an NSH input. Tooltip focus and touch follow the shared native tooltip and button contracts. |
```

## Lifted props

None. The caller already provides the query, match position, loading state and failed-file count.

## Needs from other units

- `input/input.tsx` needs to expose the input ref, composition state and focused key bindings. The bar uses `nsh/base`'s `Input` with the shared `FieldEdges` to support the focus nonce and Shift+Enter.
- `button.tsx` needs to forward tooltip content to its pressable root. The bar uses the shared `Tooltip` wrapper. NSH's tooltip does not open on keyboard focus on macOS, and it does not handle Escape as a separate dismissal key.

The fixture uses the French catalog and mirrors the RTL frame. The behavior tests also load the fixture in English to preserve the React tests' exact assertions.
