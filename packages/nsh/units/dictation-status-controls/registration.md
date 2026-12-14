# dictation-status-controls registration

## packages/nsh/harness/Harness.tsx

```tsx
import { DictationStatusControlsFixture } from "./fixtures/dictation-status-controls";
  ["dictation-status-controls", DictationStatusControlsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DictationStatusControlsFixture } from "./dictation-status-controls";
  ["dictation-status-controls", DictationStatusControlsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/dictation/DictationStatusControls.tsx": {
      "module": "src/ui/dictation-status-controls.tsx",
      "exports": {
        "DictationStatusControls": "DictationStatusControls"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| DictationStatusControls | `components/dictation/DictationStatusControls.tsx` | `src/ui/dictation-status-controls.tsx` | `useWaitingBlink` is `waitingBlink` of `src/ui/clock.ts` (the dot dims to `opacity-40`, React's `.waiting-dim`). `role="status"` becomes a polite live region; the failure's `title` becomes a row tooltip. `ButtonTooltip` is `Tooltip` (the action-toolbar unit does not export it). Like React it returns several siblings; the parent supplies the row. |
```

## Lifted props

None. `hooks/useDurationTicker` is replaced by NSH's own `waitingBlink` (`src/ui/clock.ts`).

## Needs from other units

- `dictation-waveform` (not written yet): imported as `DictationWaveform` with React's props `subscribeLevel` and `className`.
- `action-toolbar`: no `ButtonTooltip` export; `Tooltip` with `triggerClass="shrink-0"` stands in for it.
