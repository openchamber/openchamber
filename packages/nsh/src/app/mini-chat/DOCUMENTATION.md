# Mini chat screen

`MiniChat({ sessionId, directory, renderComposer?, testID? })` is the mini chat window's content for one session on the native data layer. Mount it inside the window it shows in: it reads `currentWindow()` while rendering. `MiniChatView` is the same screen over an injected `MiniChatData` (the chat column's `ChatData` plus Git branches per directory and the server's home), which the behavior test uses.

## What it mounts

- `MiniChatLayout` (session mode) for the header. Its lifted props come from the sources React's `MiniChatHeader` reads:
  - `session`, `currentSessionId`: the native session lists (`ChatData.sessions`, as the chat column reads them). React reads `useSessions()` from the sync context, which is not admitted.
  - `currentDirectory`: the `directory` the window was opened for. React reads `useDirectoryStore`, which the bootstrap sets to the same launch directory; the store is not admitted.
  - `isChatContext`: `isChatDirectoryForHome` of the session's directory against the connected server's home (`sources/filesystem-home`), as `isChatDirectoryPath` does with the roots React confirms.
  - `sessionPlace`: `resolveSessionPlace` follows `useSessionPlace` with the session UI, session worktree and projects stores. Two differences: a directory's Git branch comes from the native Git snapshots (`Workspace.git()`) instead of `useGitBranchLabel` (`stores/useGitStore`, not admitted), and `useSessionProjectLabel` is not read, so the path-matched project names the place.
  - `setPinned`, `focusMain`, `closeCurrentWindow`: the window's `level` (`floating` pinned, `normal` not), focusing the window with id `"main"` after opening the session there, and closing this window. The screen sets `floating` when it mounts, as React's mini windows open pinned. `readPinned` stays unset: a window's state does not report its level, so the header keeps its pinned start.
  - `unavailable`: React's `useSessionUnavailable`. A session neither listed nor opened for five seconds shows the layout's unavailable notice; it clears once the session is listed or opened.
- `ChatColumn` (`src/app/chat`) as the layout's `body`, in place of the layout's own `ChatContainer` below the header: the native transcript, the composer slot (`renderComposer`, by default the chat column's `ComposerHost` for the session), return to parent, search and the timeline dialog. "Return to parent" opens the parent in the mini chat itself.
- `sessionSwitcher` for the header's switcher: the list is `sessionSwitcherSources` (`src/app/session-switcher`) over the global sessions store and the native session and Git lists (`switcherNative`, or `Workspace` once per mount). React's mini window runs its own stores, so its switcher opens, marks the current session and picks inside that window only. The native windows share one set of stores, so the window keeps its own open state, marks its own session and opens a picked session in itself instead of writing `isSessionDropdownOpen` and `setCurrentSession`, which drive the main window.

The chat it shows is marked viewed while the window is open (`followViewedChat` in `app/viewed-chats.ts`), focused or not, as React's mini window does.

## The window

`openMiniChatWindow(sessionId?, select?)` (`mini-chat-window.tsx`) opens the one mini chat window at Electron's size, or focuses it. The native data layer keeps one open chat per app (`Data.openSession`), so the window follows the main window's chat: opening a mini chat for another session opens it in the main window first, and picking one in the switcher changes both. Electron keeps a window per chat. It closes with the main window.

## Not filled yet

- `contextUsage`: `buildSessionContextUsage` needs the session's messages with their token counts (`useSessionMessages`, sync context) and `useContextWindowLimits`; neither is admitted, and the native `MessageShell` carries no tokens.
- `windowControlsLayout`: no native source for the frame mode yet.
- `followZonePlacement`: `components/layout/zoneSync` is not admitted.
- "New session" in the switcher still opens the draft through the shared session UI store, so it shows in the main window; React opens it in the mini window. The mini chat has no draft mode yet.
- Mini-chat surface rules inside the chat (React's `ChatSurfaceProvider mode="mini-chat"`: no plan or multi-run actions, no message selection or reply command, links that stay out of the workspace): the native transcript takes no surface mode.
- The app-level dialogs and toaster `ElectronMiniChatApp` mounts in the mini window are not mounted here; the native windows show them in the main window.
- Double Escape to stop (`ElectronMiniChatApp`'s `onComposerEscape`): the native data layer has no abort call.

## Unadmitted modules used

- Through `src/app/session-switcher` (the switcher's list): the modules its DOCUMENTATION.md lists, which the module imports for the palette.
