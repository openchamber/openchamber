# useRoundedBox

`src/ported/hooks/useRoundedBox.ts` replaces the DOM border-box observer with the native `onLayout` event. Use `useHook(() => useRoundedBox(radii))`, then give the first tuple entry to `View.onLayout` and read the second when drawing the outline. The caller passes the actual physical radii used to draw the bubble since a native view ref has no computed-style API.

`observeRoundedBox` accepts a reactive rounded-box reading and a callback for imperative drawing. It emits only changed measurements and returns an unsubscribe callback. It does not observe a DOM node or poll a view ref.

The consumers are `steer-wait-outline` and `user-message`. `steerOutlinePath` keeps the original `RoundedBox` type shape. The original hook has no colocated tests; the native tests cover native layout, corner changes, equality and unsubscribe.
