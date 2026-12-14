# dictation-waveform registration

### packages/nsh/harness/Harness.tsx

```tsx
import { DictationWaveformFixture } from "./fixtures/dictation-waveform";
```

```tsx
  ["dictation-waveform", DictationWaveformFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { DictationWaveformFixture } from "./dictation-waveform";
```

```ts
  ["dictation-waveform", DictationWaveformFixture],
```

### packages/nsh/ui-units.json

```json
    "components/dictation/DictationWaveform.tsx": {
      "module": "src/ui/dictation-waveform.tsx",
      "exports": {
        "DictationWaveform": "DictationWaveform"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Dictation waveform | `dictation/DictationWaveform.tsx` | `src/ui/dictation-waveform.tsx` on NSH's `Canvas`: the peak level since the last sample every 60 ms (display frames), 2-point round bars 5 points apart from the right edge, the oldest dropped once the width is full, React's 0.65 level curve, a dot below a quarter point; the bar color is the theme's `surface-muted-foreground`, read at draw time so a theme switch redraws; it subscribes once on mount and unsubscribes on unmount | `ResizeObserver` and device pixel ratio (NSH's canvas redraws on resize at the screen's resolution). React has no tests of the component (`ComposerDictation.test.tsx` mocks it out) |
```

## Lifted props

None. `contexts/useThemeSystem.ts` gives React the bar color (`currentTheme.colors.surface.mutedForeground`); NSH reads the same token with `token("surface-muted-foreground")`.

## Notes

The level source is the caller's (`lib/dictation/use-dictation-audio-source.ts`'s `subscribeLevel`); this unit opens no microphone. The fixtures feed fixed level patterns on a 20 ms timer, so the drawn bars move and are not compared pixel for pixel; the layout compares the canvas box.
