# useRowTooltip

`src/ported/hooks/useRowTooltip.ts` is the native hook for `row-tooltip`. Run it through `useHook`. The native trigger supplies a `ViewRef`, and the delegated host supplies an event subscription with the row under the pointer or keyboard focus already resolved. Forward unpressed mouse hover and visible keyboard focus to `moveTo`; forward pointer leave, blur, scroll, keyboard dismissal and non-touch pointer down to `close`.

The host forwards touch and pen positions to the press handlers. Suppress the activation or context menu when the corresponding handler returns true. Forward native label or row removal updates to `refreshLabel`; the target returns `undefined` once the label or view is gone. The host supplies the attached view to the native tooltip for placement.

The hook handles delayed hover, immediate switching between open delegated targets, long-press timing, movement cancellation and timeout cleanup. There are no React tests for this hook to move.
