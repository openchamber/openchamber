# List scroll memory

The native `ScrollableOverlay`, `changes-panel`, and `received-pages-tab` should import from `src/ported/hooks/useListScrollMemory.ts`. Run the hook under `useHook` and attach its returned `ref` and `onScroll` to the same native scroller. Call `ref(null)` when that scroller detaches if the hook owner survives it. Compose `onScroll` with any existing shadow or scrollbar handler. Remove the overlay's private memory map when wiring this shared hook.

`ScrollRef.scrollTo` replaces setting `scrollTop` in the layout effect; the event's `offset.y` supplies the saved value. When `ready` is false, the scroller does not restore or record a placeholder's offset. An unchanged key on an unchanged scroller is not restored again when `ready` returns. `null` resets the scroller to the top without recording; `undefined` opts out.

`tests/ported/hooks/useListScrollMemory.test.tsx` covers all five React tests using native scroll offsets, including a preview remount and an externally owned memory map.
