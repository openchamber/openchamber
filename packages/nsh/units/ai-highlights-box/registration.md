# AI highlights box registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AIHighlightsBoxFixture } from "./fixtures/ai-highlights-box";
  ["ai-highlights-box", AIHighlightsBoxFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AIHighlightsBoxFixture } from "./ai-highlights-box";
  ["ai-highlights-box", AIHighlightsBoxFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/AIHighlightsBox.tsx": {
      "module": "src/ui/ai-highlights-box.tsx",
      "exports": {
        "AIHighlightsBox": "AIHighlightsBox"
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
| AI highlights box | `packages/ui/src/components/views/git/AIHighlightsBox.tsx` | `src/ui/ai-highlights-box.tsx` | NSH has no `listitem` role and its tooltip cannot take pointer hover on the bubble. Long-press hints use phone and tablet gestures because NSH does not report pointer type on press events. React defines no disabled, loading or error variant and has no co-located test. |
```

## Lifted props

None. The three existing message keys use NSH's `t()`.

## Needs from other units

The landed `Button` has no slot for a tooltip on its focusable view. The insert action uses a native button-role view with the landed `TooltipContent` attached directly.
