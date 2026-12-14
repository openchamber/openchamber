# useScrollToLineTarget for NSH

`packages/ui/src/lib/timing/useScrollToLineTarget.ts` is ported to `src/ported/lib/timing/useScrollToLineTarget.ts`. The export keeps its name and its options; it runs under `useHook` (`src/state/hooks`).

## What was replaced

| React | NSH |
|---|---|
| `window.requestAnimationFrame`, `window.cancelAnimationFrame` | NSH's global `requestAnimationFrame` and `cancelAnimationFrame` (one call per display frame) |
| `performance.now()` | NSH's global `performance.now()` |

The viewer it calls is any object with `scrollToLine({ lineNumber, side, align })` returning whether the line was reached. In NSH that is the diff viewer's handle; see `units/hook-components-views-pierre-diff-use-diff-scroll-to-line/registration.md` for what the native `DiffView` still needs to provide it.

## Lifted props

None.

## Not ported

Nothing else.

## Tests

packages/ui has no test of this hook. `tests/ported/lib/timing/use-scroll-to-line-target.test.tsx` covers no work without a target, a retry each frame until the viewer has the line with one `onReached`, and the five-second give-up that still reports.

## Importers

- `mobile-diff-detail` (`apps/MobileDiffDetail.tsx`)
