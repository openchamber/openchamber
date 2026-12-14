## `packages/nsh/harness/Harness.tsx`

```tsx
import { WalkthroughStagesFixture } from "./fixtures/walkthrough-stages";
  ["walkthrough-stages", WalkthroughStagesFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { WalkthroughStagesFixture } from "./walkthrough-stages";
  ["walkthrough-stages", WalkthroughStagesFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/walkthrough/WalkthroughStages.tsx": {
      "module": "src/ui/walkthrough-stages.tsx",
      "exports": {
        "WalkthroughStages": "WalkthroughStages"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Walkthrough stages | `packages/ui/src/components/views/walkthrough/WalkthroughStages.tsx` | `src/ui/walkthrough-stages.tsx` | NSH has no `listitem` role, so each stage is a named group in the list. The caller supplies `progress` as in React; the progress hook's pacing and its tests belong to that hook. |
```

## Lifted props

None. `progress` is already required by React. Its type comes from `useWalkthroughStageProgress.ts`; the list does not run that hook.

## Needs from other units

None. The active marker uses the landed shared `Spinner`. The component has no interactive controls or keyboard bindings.
