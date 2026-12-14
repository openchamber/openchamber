# Tool row body registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ToolRowBodyFixture } from "./fixtures/tool-row-body";
  ["tool-row-body", ToolRowBodyFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ToolRowBodyFixture } from "./fixtures/tool-row-body";
  ["tool-row-body", ToolRowBodyFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/parts/toolRow/ToolRowBody.tsx": {
      "module": "src/ui/tool-row-body.tsx",
      "exports": {
        "ToolRowBody": "ToolRowBody"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Tool row body | `packages/ui/src/components/chat/message/parts/toolRow/ToolRowBody.tsx` | `src/ui/tool-row-body.tsx`: expanded content, silent and visible loading, and retry after a failed load | Fetching and the progress delay belong to the caller's completion hook. The expanded result and the two click targets use their own units. No React tests target this module directly. |
```

## Lifted props

None. `completion` is already a required React prop carrying the result of `@/hooks/useToolContentCompletion`; the caller owns the fetch, delay and retry state. The rest of the expanded content props follow `ToolExpandedContent`, including its native header actions slot.

## Needs from other units

- `block-line` supplies `BlockBody`. Its `testID`, `stripTestID` and `strokeTestID` follow the existing `tool-block-line` implementation. The line is hidden from accessibility and outside the tab order. A pointer press calls `onToggle` once and leaves the retry action alone.
- `tool-result-parts` supplies `QuietAction` with `testID`, `label` and `onClick`. The button is named by the translated label, has no disabled state, brightens on hover and keyboard-visible focus, and takes one press on click, Enter or Space. It stops the press from reaching other actions. The body removes it while loading.
- `tool-expanded-content` supplies `ToolExpandedContent`. The fixture uses the empty output, an unanswered question and an error returned by the tool. It supplies no header actions slot.
