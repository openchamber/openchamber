# useFoldMotion

`src/ported/hooks/useFoldMotion.ts` keeps the fold classifier, explicit toggle wrapper, self-closing capture and replay scheduling from the React hook. `components/chat/MessageList.tsx` (`message-list`) calls it through `useHook`.

The native list supplies `FoldMotionListHandle` instead of `getScrollableNode()`. Its row index implements `isAboveViewport` using the measured header's bottom and the viewport's top. `captureFold` and `captureShift` snapshot positions before updating the list and return the native replay callbacks; `stop` cancels active motion when the session changes or the list closes. A capture may return null for reduced motion or unmeasurable rows. The list retains responsibility for maintaining the reading anchor and for painting the actual row transitions; the hook schedules replays after the row projection changes and discards a capture from a replaced list.

The hook does not animate an automatic fold above the reader, but still delegates explicit toggles and preserves their original options. It also identifies shifts in an open preview group using the first visible message and slice boundary. The browser HTML clones and Web Animations API are replaced by the list's native motion callbacks.
