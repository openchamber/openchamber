# fork-session-dialog registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ForkSessionDialogFixture } from "./fixtures/fork-session-dialog";
  ["fork-session-dialog", ForkSessionDialogFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ForkSessionDialogFixture } from "./fork-session-dialog";
  ["fork-session-dialog", ForkSessionDialogFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/ForkSessionDialog.tsx": {
      "module": "src/ui/fork-session-dialog.tsx",
      "exports": {
        "ForkSessionDialog": "ForkSessionDialog"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Fork session dialog | `session/ForkSessionDialog.tsx` | `src/ui/fork-session-dialog.tsx`: Start new session with the model (`ModelSelector`), effort (`ThinkingPill`, reset when the model has none), primary agent (`AgentSelector`) and instructions (an error while empty), Create worktree and Run as goal (which swaps the default instructions), Cancel and Send (Sending… while submitting), mod+Return sends; opening reloads the catalog and resets every field from the config store, a space that refuses the provider moves to its usable model | Git repository and isolation checks, the remote catalog directory, the space offer, the agents store load and the git status refresh are the host's: lifted props; one fixture state (a dialog), the rest by interactions |
```

## Lifted props

- `catalogDirectory` stands for `useRemoteCatalogDirectory(projectDirectory)` (`lib/locations/useRemoteCatalogDirectory.ts`).
- `canCreateWorktree` stands for `useIsGitRepo(...) === true` and neither directory isolated (`stores/useGitStore.ts`, `lib/locations/traits.ts`, `sync/session-ui-store` worktree metadata). Absent: false.
- `isVSCodeRuntime` stands for `isVSCodeRuntime()` (`lib/desktop.ts`). Absent: false.
- `spaceOffer` stands for `useSpaceModelOffer` with `spaceOfferAllows` and `modelForSpaceOffer` (`lib/spaces/space-model-offer.ts`), given only while an offer is held. Absent: no offer.
- `onLoadAgents` stands for `useAgentsStore().loadAgents` (`stores/useAgentsStore.ts`); `onEnsureGitStatus` for `useGitStore().ensureStatus(directory, git)` with `useRuntimeAPIs().git`.

## Needs from other units

- `model-selector` (W5): `ModelSelector` with React's props (`providerId`, `modelId`, `className`, `dropdownPortalToBody`, `spaceDirectory`, `onChange`).
- `thinking-pill`: `ThinkingPill` (`value`, `options`, `disabled`, `onChange`).
- `commands-agent-selector`: `AgentSelector` (`agentName`, `filter`, `dropdownPortalToBody`, `onChange`).

## Fixture notes

React draws one modal dialog per page (the rest of the page goes inert), so the fixture is one dialog. It now opens on a git folder in both fixtures (React: `worktreeProjectDirectory` with a fresh git status in `useGitStore`, so `ensureStatus` does not refetch; NSH: `canCreateWorktree`), so the worktree toggle is drawn and compared. The sending, VS Code and no-effort looks are behavior-test parameters of the NSH fixture only (`submitting`, `vscode`, `model=mini`); React reaches them through props and stores the single reference page does not switch.
