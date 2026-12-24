# Branch comparison selector registration

## packages/nsh/harness/Harness.tsx

```tsx
import { BranchComparisonSelectorFixture } from "./fixtures/branch-comparison-selector";
  ["branch-comparison-selector", BranchComparisonSelectorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { BranchComparisonSelectorFixture } from "./branch-comparison-selector";
  ["branch-comparison-selector", BranchComparisonSelectorFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/BranchComparisonSelector.tsx": {
      "module": "src/ui/branch-comparison-selector.tsx",
      "exports": {
        "BranchComparisonSelector": "BranchComparisonSelector"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Branch comparison selector | `components/views/git/BranchComparisonSelector.tsx` | `src/ui/branch-comparison-selector.tsx` | Native Command uses a flat item list, so it has no separate padding between Automatic and the branch rows. Native tooltips show branch refs from the web row titles. The reference fixture mounts the phone row with a phone-width reading for the device hook and opens the controls together so the popups can be captured in one frame. |
```

## Lifted props

- `tabletLayout?: Pick<TabletLayout, "enabled">` supplies the value read from `useTabletLayout` in `@/lib/device`. By default, the native picker stays anchored on tablets and when the window's short side is at least 600 points. Otherwise `mobile` uses a sheet.

## Reference fixture

The page reader sets its window size after the rows mount. The fixture ignores that change: rows that read the window again would all become tablets, and the phone sheet would be stored as an anchored popup.

## Needs from other units

- `src/ui/command.tsx` needs the equivalent of unlabelled `CommandGroup` boundaries to preserve the space between Automatic and the branch results. The selector uses its flat `items` API.
