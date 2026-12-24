# work-status-primary-group registration

### packages/nsh/harness/Harness.tsx

```tsx
import { WorkStatusPrimaryGroupFixture } from "./fixtures/work-status-primary-group";
  ["work-status-primary-group", WorkStatusPrimaryGroupFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusPrimaryGroupFixture } from "./work-status-primary-group";
  ["work-status-primary-group", WorkStatusPrimaryGroupFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusPrimaryGroup.tsx": {
      "module": "src/ui/work-status-primary-group.tsx",
      "exports": {
        "WorkStatusPrimaryGroup": "WorkStatusPrimaryGroup"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Work status primary group | `chat/work-status/WorkStatusPrimaryGroup.tsx` | `src/ui/work-status-primary-group.tsx`: the session section (context fill and meter, cost with its alert color, compacted note, cost breakdown, last reply's cache hit, the goal row) and the project section (attention callout, space, machine, branch with ahead and behind, nested repository, changed files with `DiffCount`, pull request with its pill and checks), the opening of git, changes, context and the pull request by runtime (desktop through `useUIStore`, phone and VS Code through lifted actions), and presence | Everything that reads a store or a hook outside shared-modules.json comes in as a prop (Lifted props below), so the git status refresh effects (`ensureStatus`, `fetchStatus` after a worktree's bootstrap, `onGitRefreshHint`) belong to whoever supplies `gitStatus`. The cost's color is a `text-status-*` class, React's inline `color` of the same token. Both fixtures draw every state: the reference fixture seeds React's git, PR status, spaces, nodes, session cost and cost settings stores and wraps the phone state in React's mobile and leave-work-status providers. Not ported: the VS Code runtime and the worktree bootstrap wait as fixture states (React reads them from `lib/desktop` and the bootstrap hook, which a fixture cannot set); both are props here |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `draftSpace?` | `useDraftRemoteTarget()` (`lib/locations/useDraftRemoteTarget`) | `null` |
| `gitDirectory?: string \| null` | `useNestedGitDirectory(repositoryDirectory)` (`hooks/useNestedGitDirectory`) | The repository directory |
| `gitStatus?: GitStatus \| null` | `useGitStore` status of `gitDirectory` and its refresh effects (`stores/useGitStore`, `lib/background-network`, `lib/sessionEvents`) | `null` |
| `statusPending?: boolean` | `useWorktreeBootstrapPending(gitDirectory)` and the wait for the status after it (`hooks/useWorktreeBootstrapPending`) | `false` |
| `spaceName?: string \| null` | `useSpaceNameOf(directory)` (`lib/spaces/space-mark`) | none |
| `machineMark?: { name } \| null` | `useNodeMark(nodeIdOfLocation(directory))` (`lib/locations/nodes-store`, `lib/locations/location`) | none |
| `projectLabel?` | `useSessionProjectLabel(sessionId, directory)` (`components/session/useSessionProjectLabel`) | none |
| `prSummary?: PrVisualSummary \| null` | `useFreshestSourceControlVisualSummaryForBranch(gitDirectory, branch)` (`stores/useGitHubPrStatusStore`) | none |
| `prDescriptor?: SourceControlProviderDescriptor` | `useSourceControlProvider(prSummary.provider)` (`lib/source-control/providers/registry`) | `#<number>` and the pull request wording |
| `sessionMessages?: Message[]` | `useSessionMessages(sessionId, directory)` (`sync/sync-context`) | `[]` |
| `contextLimit?: number \| null` | `useContextWindowLimits(sessionId, directory).context` (`hooks/useContextWindowLimits`) | The default limit |
| `costRollup?` | `useSubagentCostRollup(sessionId)` (`components/chat/work-status/useSubagentCostRollup`) | No cost |
| `costSettings?: SessionCostSettings` | `useSessionCostSettingsStore(selectSessionCostSettings)` (`stores/useSessionCostSettingsStore`) | Alerts off |
| `usageTone?: (percent) => tone` | `resolveUsageTone` (`lib/quota/utils`) | React's thresholds: warn from 50, critical from 80 |
| `isVSCode?: boolean` | `isVSCodeRuntime()` (`lib/desktop`) | `false` |
| `mobile?: { openChanges } \| null` | `useMobileAppActions()` (`apps/mobileAppContext`) | `null` (desktop) |
| `openTrackerItem?`, `leaveWorkStatus?` | `useOpenTrackerItem()` (`components/sourceBoard/openTrackerItem`), `useLeaveWorkStatus()` (`components/chat/work-status/leaveWorkStatus`) | Nothing opens |
| `openExternalUrl?` | `openExternalUrl` (`lib/url`) | Nothing opens |
| `onPresenceChange?: (present) => void` | `useReportWorkStatusPresence('session-repository', …)` (`components/chat/work-status/presenceContext`) | Not reported |

## Space between the two sections

React's section brings its own 20 px (`[&:not(:first-child)]:mt-5`). An NSH section has no margin: whoever stacks sections adds the 20 px, as `work-status-section-list.tsx` does with `gap-5`. React's fixture stacks the sections 8 px apart, so they stand 28 px apart there, and the NSH fixture uses `gap-7` for the same place.

## Needs from other units

- work-status-primitives: `WorkStatusSection`, `WorkStatusRow`, `WorkStatusValue`, `WorkStatusPill`, `WorkStatusCallout`, `WorkStatusMeter`, `WorkStatusNote` with React's props plus `testID` on `WorkStatusSection` and `WorkStatusRow`; colors arrive as React's CSS strings (`var(--status-error)`, `var(--pr-open)`, `color-mix(…)`).
