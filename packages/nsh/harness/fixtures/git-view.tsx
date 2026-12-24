import { signal, View } from "nsh";

import { copy as easterEggs } from "@/lib/easter-eggs/copy/en";

import { GitView } from "../../src/ui/git-view";
import type { GitViewState } from "../../src/ui/git-view";
import { cleanGitViewStatus, gitViewCleanLine, gitViewDiagnostic, gitViewHeight, gitViewStates } from "../../src/ui/git-view.states";
import type { GitViewFixtureState } from "../../src/ui/git-view.states";
import { probe } from "../probe";

const noop = () => {};
Object.assign(easterEggs.gitClean, { everyday: [gitViewCleanLine], halloween: [], newYearsEve: [], newYearsDay: [] });

function GitFixtureFrame(props: { fixture: GitViewFixtureState }) {
  const { id, width, direction, directory, state, diffScope } = props.fixture;
  const retrying = signal(false);
  const stashes = signal(false);
  const root = directory ?? "";
  const view = (): GitViewState => {
    switch (state) {
      case "worktree-error":
        return retrying() ? { kind: "checking" } : {
          kind: "worktree-error",
          onRetry: () => {
            probe(`${id}:retry`)();
            retrying.set(true);
          },
        };
      case "unreadable":
        return { kind: state, props: { directory: root, message: gitViewDiagnostic } };
      case "nested":
        return {
          kind: state,
          props: { root, rootIsGitRepo: false, resolvedIsGitRepo: false, nestedRepos: [], onRetryDiscovery: noop },
        };
      case "working":
        return {
          kind: "ready",
          scope: {
            kind: "working",
            header: {
              directory: root, status: cleanGitViewStatus, localBranches: ["main"], remoteBranches: [], branchInfo: undefined,
              syncAction: null, remotes: [], onFetch: noop, onPull: noop, onSync: noop, onPublish: noop, onChooseSyncTargets: noop,
              onRemoveRemote: noop, removingRemoteName: null, onCheckoutBranch: noop, onCreateBranch: async () => {},
              activeIdentityProfile: null, availableIdentities: [], onSelectIdentity: noop, isApplyingIdentity: false, isWorktreeMode: false,
              onOpenStashes: () => stashes.set(true),
            },
            onOpenStashes: () => stashes.set(true),
            operationStatus: { entry: { reads: [], executing: false, checking: false, problem: "repository" }, onRefresh: noop, onCancel: noop },
          },
          stashes: {
            open: stashes(), onOpenChange: stashes.set, directory: root,
            hasUncommittedChanges: false, hasStagedChanges: false, uncommittedFileCount: 0, onChanged: async () => {},
          },
        };
      case "review":
        return {
          kind: "ready",
          scope: {
            kind: "review",
            props: {
              isWide: false, rootDirectory: root, effectiveDirectory: root, activeDiffScope: "commit",
              onScopeChange: noop, totalWorkingFileCount: 0, onCopyCommitHash: noop, onCommitConflict: noop,
              onCommitActionSuccess: noop, rootIsGitRepo: true, nestedRepos: [],
            },
          },
        };
      default:
        return { kind: state };
    }
  };
  return (
    <View testID={`${id}-frame`} style={{ width, height: gitViewHeight, direction }}>
      <GitView testID={id} isActive={false} view={view()} diffScope={diffScope} onDiffScopeChange={probe(`${id}:scope`)} />
    </View>
  );
}

export function GitViewFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {gitViewStates.map((fixture) => <GitFixtureFrame fixture={fixture} />)}
    </View>
  );
}
