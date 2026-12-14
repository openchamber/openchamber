# GitPanelSyncActions registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GitPanelSyncActionsFixture } from "./fixtures/git-panel-sync-actions";
  ["git-panel-sync-actions", GitPanelSyncActionsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GitPanelSyncActionsFixture } from "./git-panel-sync-actions";
  ["git-panel-sync-actions", GitPanelSyncActionsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/GitPanelSyncActions.tsx": {
      "module": "src/ui/git-panel-sync-actions.tsx",
      "exports": {
        "GitPanelSyncActions": "GitPanelSyncActions"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Git panel sync actions | `views/git/GitPanelSyncActions.tsx` | `src/ui/git-panel-sync-actions.tsx`: mounts the ported `SyncActions` only outside isolated spaces | The caller supplies `inSpace`, the result of the React directory hook. The wrapper has no React tests of its own. |
```

## Lifted props

- `inSpace?: boolean` carries the result of `@/lib/spaces/useGitPanelInSpace`. Omit it to show sync actions, as React does when there is no isolated-space directory. A true value unmounts the entire child, including any open popup.

## Needs from other units

- `./sync-actions` exports `SyncActions` with React's props. Its root takes the optional `testID`. Its controls and popup parts use that ID as the prefix for `primary`, `trigger`, `primary-tooltip-trigger`, `primary-tooltip`, `trigger-tooltip`, `menu`, `push`, `pull`, `fetch-${remote.name}`, `remove-${remote.name}`, and `remove-${remote.name}-tooltip`. The primary tooltip trigger has a separate ID when it can take keyboard focus on behalf of the disabled primary button.
- `SyncActions` owns the menu, spinner, tooltip, and keyboard and pointer behavior. The interaction fixture opens the menu using the actual trigger and lets the remove callback set `removingRemoteName` while the menu is still open. Git header compact and tight modes belong to the desktop toolbar that wraps `SyncActions` directly. `GitPanelSyncActions` is used in mobile Changes.
