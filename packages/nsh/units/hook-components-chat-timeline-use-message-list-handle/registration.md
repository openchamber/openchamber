# useMessageListHandle

`src/ported/components/chat/timeline/useMessageListHandle.ts` keeps the `MessageListHandle` operations and the original callback/object ref lifecycle. The `message-list` unit hosts it through `useHook` with the row indexes, unread start, and reasoning reveal target from the same selectors as React.

`TimelineListSurface` is the native list adapter: `viewport()` reads the current scroll viewport and bounds; the row, message, and turn registries report content-space positions from native layout. `mountedMessages()` supplies the messages for anchor capture. The list maps index, offset, and end requests to its native `ListRef`, and subscribes to native user scroll intent.

The hook preserves the 50-point message landing inset, quote fold expansion, virtualized row fallback, and anchor restoration. One bounded frame loop corrects late measurements; it is cancelled by user scroll intent, a newer jump, a session change, or disposal. Tests cover a message jump that follows its row while earlier rows grow, cancellation, and folded-message/anchor navigation. The reply-start jump React removed is gone here too. Retaining mounted transcript instances during reconnect belongs to the list view and is not reimplemented in this hook.
