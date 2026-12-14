# In-progress operation banner registration

## packages/nsh/harness/Harness.tsx

```tsx
import { InProgressOperationBannerFixture } from "./fixtures/in-progress-operation-banner";
  ["in-progress-operation-banner", InProgressOperationBannerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { InProgressOperationBannerFixture } from "./in-progress-operation-banner";
  ["in-progress-operation-banner", InProgressOperationBannerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/InProgressOperationBanner.tsx": {
      "module": "src/ui/in-progress-operation-banner.tsx",
      "exports": {
        "InProgressOperationBanner": "InProgressOperationBanner"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| In-progress operation banner | `packages/ui/src/components/views/git/InProgressOperationBanner.tsx` | `src/ui/in-progress-operation-banner.tsx` | The shared native tooltip does not follow keyboard focus into a child of its trigger or dismiss on Escape. The React component has no local tests. |
```

## Lifted props

None.

## Needs from other units

The shared `Tooltip` needs keyboard focus forwarding from a child control and Escape dismissal to match React's `ButtonTooltip`. The trigger wrapper still lets users hover a disabled button.
