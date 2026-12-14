# Motion tuning panel

## Lifted props

- `initialTuning` supplies the initial value from `@/lib/motion/tuning`'s `readMotionTuning`. If absent, the panel uses React's defaults.
- `onApplyTuning(tuning, persist)` stands for `@/lib/motion/tuning`'s `applyMotionTuning`. It receives `false` on mount and `true` after each changed slider value. The host applies the values to its motion system and persists edits.
- `onResetTuning()` stands for `@/lib/motion/tuning`'s `resetMotionTuning`. The host clears saved values and restores its own motion defaults. The panel restores its displayed defaults even without a callback.
- `open` and `onOpenChange` optionally let a parent own visibility. Without `open`, the panel starts closed and owns the Ctrl+Alt+M / Cmd+Alt+M shortcut.

## Reference fixture

React initializes each instance from browser storage. The fixture seeds storage before mounting each instance, opens the visible frames with React's own shortcut, then mounts the closed frame. Tagging only adds test IDs. The Ukrainian caption labels the narrow fixture; the production panel retains the React developer tool's intentionally untranslated copy.

## Needs from other units

None.

## packages/nsh/harness/Harness.tsx

```tsx
import { MotionTuningPanelFixture } from "./fixtures/motion-tuning-panel";
  ["motion-tuning-panel", MotionTuningPanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { MotionTuningPanelFixture } from "./motion-tuning-panel";
  ["motion-tuning-panel", MotionTuningPanelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/dev/MotionTuningPanel.tsx": {
      "module": "src/ui/motion-tuning-panel.tsx",
      "exports": {
        "default": "MotionTuningPanel"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Motion tuning panel | `dev/MotionTuningPanel.tsx` | `src/ui/motion-tuning-panel.tsx`: the same five knobs, spring readouts, Reset, Close and developer shortcut | The host supplies stored tuning, live application and reset through props. Sliders use NSH's adjustable control and theme colors in place of Chromium's range painting. React keeps this developer tool's labels out of its translation catalogs. |
```
