# Fitting composer labels

`composer-draft-targets` calls this hook under `useHook` with a stable measurement snapshot, replaced after `onLayout` reports the next row or child size, or after label content or morphing state changes. The snapshot contains the width inside row padding, in-flow child widths, their gap, and text widths capped at the rendered maximum. Each label also reports its own gap and, where present, the width of the icon standing in for it.

The hook folds one present label at a time in priority order and restores in reverse order once its width fits. While a width transition is active or measurements are unavailable, it keeps the previous set. The caller retains each folded label's accessible name when it hides the visual text.

There is no co-located React test. The composer still needs to wire the row and uncropped text measurements to this hook.
