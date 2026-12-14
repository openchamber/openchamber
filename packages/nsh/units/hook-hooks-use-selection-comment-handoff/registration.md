# Selection comment handoff

`text-selection-menu` calls this hook under `useHook`. Its container ref provides `resolveQuote(messageId, anchor)`, which maps the stored quote anchor to native selection geometry in the current transcript. It returns `null` if the quote cannot be placed or starts outside the owning message fragment; this replaces the DOM range and chat-root lookup. Placement and draft attachments retain the native caller's types.

The host supplies one stable handoff store for both menu owners. It preserves the React store's two-second expiry and matching dictation hold, rejects a take by the owner that left the draft, and consumes an entry only if placement succeeds. Without a store or key, no handoff runs. The port leaves the latest draft during layout cleanup and restores only after the new owner mounts.

There is no co-located React hook test. The native quote resolver and the handoff store still need to be wired into the menu.
