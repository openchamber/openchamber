## `packages/nsh/harness/Harness.tsx`

```tsx
import { VirtualizedCodeBlockFixture } from "./fixtures/virtualized-code-block";

  ["virtualized-code-block", VirtualizedCodeBlockFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { VirtualizedCodeBlockFixture } from "./virtualized-code-block";

  ["virtualized-code-block", VirtualizedCodeBlockFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/parts/VirtualizedCodeBlock.tsx": {
      "module": "src/ui/virtualized-code-block.tsx",
      "exports": {
        "VirtualizedCodeBlock": "VirtualizedCodeBlock"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Virtualized code block | `components/chat/message/parts/VirtualizedCodeBlock.tsx` | `src/ui/virtualized-code-block.tsx`: measured rows in the shared vertical scroller and one horizontal viewport; plain source and supplied syntax runs; optional line-number gutter | Browser-only CSS row styles and height expressions have no direct native equivalent. |
```

## Lifted props

- `highlighted` carries the selected result of `components/code/useHighlightedLines.ts`. Pass `lines` when ready, `carriedLines` while loading, or `null` on failure. Missing entries display the current source text. `language` stays in the props for callers that obtain a result by language.
- `syntaxVars` carries `components/chat/markdown/markdownSyntaxVars.ts`'s output for the theme from `contexts/useThemeSystem.ts`. Without overrides, the native theme supplies syntax tokens and the success and error colors for diff tokens. Pass the resolved variables to retain a theme's dedicated inserted and deleted syntax colors.

## Native behavior

- The scroller keeps React's 80-row threshold, 20-point estimate and 20-row overscan. Native layout measurements correct the virtual offsets. All lines and gutters share one horizontal offset, and the block retains widths already measured as rows leave the vertical window. Numbers are excluded from selection.
- Ready highlighting uses native text spans. React's pending and failed states both show source text when no carried highlight exists; the React fixture renders the same plain appearance with the text grammar. The React module has no adjacent component tests or named controls.
- The unit interprets pixel, rem and viewport heights. It applies the row callback's solid fill, border, opacity, size and spacing where the native view supports them.

## Needs from other units

None. The horizontal viewport nests inside `ScrollableOverlay` to keep its vertical thumb at the pane edge.
