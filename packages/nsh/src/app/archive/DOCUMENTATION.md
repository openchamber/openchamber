# Archive

The Archive of chats, the same host for the desktop page (`ArchivePage`) and the phone's full-screen surface (`ArchiveHost` with `layout="mobile"`). The view is `ui/archive-view.tsx`.

- `archive-model.ts` reads the global sessions store through React's own selectors (`components/views/archive/sessionSelectors`), so the page does not depend on what the sidebar has loaded. A chat that cannot be restored on its own is left out, an archived child of an open chat is listed, and rows being removed hide at once. A failed load says so: the status is the store's.
- Buckets are projects, deleted spaces (read-only, no Restore) and Other projects. A chat archived with its worktree belongs to the project the worktree came from, and the project's bucket lists its archived worktrees with Restore and Delete (`app/worktrees/archive-actions.ts`).
- `archive-search.ts` runs `useConversationSearch` once per page over the request the view gives it, as React's page does, and opens a hit with `openSessionLink`.
