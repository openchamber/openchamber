# Tool row diff preview registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ToolRowDiffPreviewFixture } from "./fixtures/tool-row-diff-preview";
  ["tool-row-diff-preview", ToolRowDiffPreviewFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ToolRowDiffPreviewFixture } from "./tool-row-diff-preview";
  ["tool-row-diff-preview", ToolRowDiffPreviewFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/parts/toolRow/DiffPreview.tsx": {
      "module": "src/ui/tool-row-diff-preview.tsx",
      "exports": {
        "DiffPreview": "DiffPreview"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Tool row diff preview | `packages/ui/src/components/chat/message/parts/toolRow/DiffPreview.tsx` | `src/ui/tool-row-diff-preview.tsx`: the raw patch while pending or above the size cap, otherwise the visual renderer in the supplied layout | Browser chunk retry and recovery have no native counterpart because the renderer is bundled. The reference fixture suspends the real renderer through its theme context to capture the pending fallback. |
```

## Lifted props

- `toolPartDiffPreviewPending` is the pending state of the rich renderer from React's `lib/chunkLoadRecovery.ts` and its `Suspense` boundary. It defaults to ready because NSH bundles the renderer. When pending, it displays the original patch through `PlainDiffFallback`.

The size check reuses the existing NSH `src/lib/tool-diff-preview-limit.ts` used by `PlainDiffFallback`.

## Needs from other units

- `tool-part-diff-preview`: the default `ToolPartDiffPreview` export with `diff` and `diffViewMode`, including its renderer-error fallback.
- `diff-view-toggle`: the `DiffViewMode` type. The tool row owns the button; the preview receives the mode.

## Behavior coverage

`DiffPreview.tsx` has no adjacent React tests or controls. Its two modes, pending fallback, and capped patch are covered here. The surrounding `ToolPart.diff-toggle.test.tsx` checks which headers have toggles, their labels and pressed state, and that a click updates all previews. Those button assertions belong to the row and toggle units. The rich renderer owns rendering errors and an empty patch.
