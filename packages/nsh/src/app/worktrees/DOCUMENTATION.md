# Worktrees

Opening, creating, listing and deleting the worktrees of a project. Removal itself is in `app/shell/worktree-removal.ts`, the quick worktree in `app/draft/quick-worktree.ts`.

- `worktree-topology.ts` (`useWorktreeTopology`) is the discovery React keeps inside `SessionSidebar`. The desktop and phone shells run it once, next to the project follower. It publishes `availableWorktreesByProject` and `worktreeDiscoveryByProject` to the session UI store. Session admission reads that map: without it `setCurrentSession` refuses a chat that lives in a worktree, and the click does nothing. It also feeds the draft's branch picker, Hand to a lead and the session's project. A project whose read failed offline is read again once connected, and `useWorktreeTopologyEvents` refreshes it on `worktree-changed`, on a created session and when the window comes back.
- `rawWorktreesByProjectRef` is shared with the sidebar's worktree menu, so a menu refresh and a discovery that finish out of order cannot overwrite each other.
- `new-worktree-host.tsx` (`NewWorktreeDialogHost`) supplies the New worktree dialog for the sidebar, the composer, Issues and PRs and the phone. Without a requested project it uses the active one, as React does.
- `project-worktrees-section.tsx` supplies the Manage worktrees page. Delete goes through `sessionEvents.requestDelete` with every chat in the worktree and their children, so the app's one delete dialog counts and archives them.
- `archive-actions.ts` restores and deletes archived worktrees. It repeats React's `useWorktreeArchiveActions` because that hook returns a React dialog element.

## packages/ui modules

`components/session/sidebar/sessionWorktreeMenu`, `components/session/sidebar/worktreeDiscoveryForce`, `components/session/sidebar/projects/worktreeFirstSeen`, `components/sections/openchamber/useProjectWorktrees`, `hooks/useWorktreeTopologyEvents`, `lib/worktrees/*`, and the reference readers the New worktree dialog uses.
