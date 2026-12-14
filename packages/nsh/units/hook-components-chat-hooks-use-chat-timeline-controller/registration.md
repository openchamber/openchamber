# `useChatTimelineController`

`packages/nsh/src/ported/components/chat/hooks/useChatTimelineController.ts` keeps the history, turn model, navigation and active-turn result contract under `useHook`. It retains one history batch in flight per timeline identity.

Pass the native transcript's `turnWindowModel` projection alongside its messages. The React model builder pulls in `sync/optimistic.ts` through `timelineRoles`, which is not a native runtime dependency. The controller uses the supplied mappings for turn and message navigation.

Replace the DOM scroller with a `ScrollRef`. The owner supplies `readViewport`, returning the current offset, content height and viewport height from native scroll and layout events. Increment `viewportRevision` on committed layouts so a prepend can wait for native geometry. The message list supplies the same anchor and row-ID actions, translated to native list operations. `mobile` selects the mobile history triggers in place of the web runtime query.

The WebKit overflow toggle and RAF watchdog are browser-specific. Native fallback compensation calls `ScrollRef.scrollTo` once; native virtualized rows use their anchor contract. There is no queued WebKit correction to cancel after a timeline retires. The tests cover prepend classification, page count and limits, existing data without a mounted row, initial cache, cancelled navigation, duplicate requests, and isolation of the next timeline's loading flag and viewport anchor. Native momentum cancellation itself remains a renderer integration check.

Use from the native equivalents of `useColumnHistory`, `useColumnTimelineScroll`, and turn navigation. Those hooks feed `chat-container` and `chat-viewport`, backed by the `message-list` handle. The React controller is not imported by the native one.
