# Preview refresh button registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { PreviewRefreshButtonFixture } from "./fixtures/preview-refresh-button";
  ["preview-refresh-button", PreviewRefreshButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { PreviewRefreshButtonFixture } from "./preview-refresh-button";
  ["preview-refresh-button", PreviewRefreshButtonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/references/PreviewRefreshButton.tsx": {
      "module": "src/ui/preview-refresh-button.tsx",
      "exports": {
        "PreviewRefreshButton": "PreviewRefreshButton"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Preview refresh button | `references/PreviewRefreshButton.tsx` | `src/ui/preview-refresh-button.tsx`: keeps its size and disables activation with a spinning icon while the refresh is pending | HTML button type has no native form counterpart. Escape dismisses the keyboard-focused tooltip; the native tooltip dismisses a mouse hover on pointer leave or press. |
```

## Lifted props

None. `onRefresh` and `className` are the React props. The fixture drives pending, success and failure through `onRefresh`.

## Needs from other units

The ported action toolbar does not export `ButtonTooltip`. This unit uses the landed `Tooltip` with its `triggerClass`, the same bottom placement and the 6-point offset.
