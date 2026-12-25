# Mini chat screen

A Mini Chat is a window of its own with one chat, as `ElectronMiniChatApp` is: its own JS runtime, stores, open chat and composer over the app's one connection ([windows](../../../DESKTOP.md#windows)).

- `MiniChatRoot({ request })` is the window's content. Loading the module makes the whole runtime a Mini Chat: `markMiniChatWindow()`, the `mini-chat` chat surface for every packages/ui hook, and no claim on the last active session. It starts the app's bridges, the shell events (open a session, New session, zoom), `MINI_CHAT_SHORTCUT_IDS`, the shared trust and question dialogs and the toaster.
- `MiniChatView` is the same screen over an injected `MiniChatData` (the chat column's `ChatData` plus Git branches per directory and the server's home), which the behavior test uses.

## What decides the body

`useSessionUIStore`, as in React: `currentSessionId` shows `ChatColumn`, an open `newSessionDraft` shows the draft. The request opens one of them once: a session, a draft in a project, or a draft in Chats when it names neither. A runtime switch resets the stores, so the request opens again when nothing is open after it.

- The draft is React's compact one: `DraftWelcome` above, the composer with its target selectors below. The chat it starts takes its place in the same window.
- The switcher, "return to parent" and a child session open in this window.
- The chat is marked viewed while the window is open, focused or not. The other windows hear of it by `openchamber:mini-chat-viewed`, repeated because `setExternallyViewedSession` forgets it after 15 s.

## The header

- `sessionPlace` follows `useSessionPlace`, except that a directory's Git branch comes from the native Git snapshots (`Workspace.git()`) and `useSessionProjectLabel` is not read, so the path-matched project names the place.
- `unavailable` is React's `useSessionUnavailable`: a session neither listed nor opened for five seconds.
- The window opens pinned (`level: "floating"`). "Open in main" hands the chat or the draft's target to the main window and closes this one.

## What a Mini Chat leaves out

`isMiniChatWindow()` drops the work status card, save as plan, multi-run, compare, message selection, image and read-aloud actions, start from an answer, a prompt's fork and the pending steer's actions, as React's `ChatSurfaceProvider mode="mini-chat"` does.

## Not filled yet

- `windowControlsLayout`: Mini Chat opens on macOS only, which draws its own controls.
- Double Escape to stop (`onComposerEscape`): the composer's own Escape applies.
