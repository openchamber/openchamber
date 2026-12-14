import { host, signal, View } from "nsh";

import type { GitAPI } from "@/lib/api/types";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { useCommitActions } from "../../src/ui/use-commit-actions";
import {
  BRANCH_ERROR,
  COMMIT_ACTIONS_DIRECTORY,
  commitActionsState,
  commitEntry,
  fixtureActions,
} from "../../src/ui/use-commit-actions.states";
import type { CommitActionsState } from "../../src/ui/use-commit-actions.states";
import { probe } from "../probe";

type Git = Pick<GitAPI, "checkoutCommit" | "createBranch" | "cherryPick" | "revertCommit" | "resetToCommit">;

function fixtureGit(state: CommitActionsState): Git {
  return {
    checkoutCommit: async (directory, hash) => {
      probe(`checkout:${directory}:${hash}`)();
      return { success: true };
    },
    createBranch: async (directory, branch, hash) => {
      probe(`branch:${directory}:${branch}:${hash}`)();
      if (state.outcome === "error") throw new Error(BRANCH_ERROR);
      if (state.outcome === "pending") return new Promise(() => {});
      return { success: true, branch };
    },
    cherryPick: async (directory, hash) => {
      probe(`cherry-pick:${directory}:${hash}`)();
      return state.outcome === "conflict"
        ? { success: false, conflict: true, conflictFiles: ["first.ts", "second.ts"] }
        : { success: true };
    },
    revertCommit: async (directory, hash) => {
      probe(`revert:${directory}:${hash}`)();
      return { success: true };
    },
    resetToCommit: async (directory, hash, mode, force) => {
      probe(`reset:${directory}:${hash}:${mode}:${force}`)();
      return { success: true };
    },
  };
}

function CommitActionsFrame({ state }: { state: CommitActionsState }) {
  const actions = useCommitActions({
    directory: state.noDirectory ? undefined : COMMIT_ACTIONS_DIRECTORY,
    git: fixtureGit(state),
    onCopyHash: (hash) => probe(`copy:${hash}`)(),
    onConflict: (result) => probe(`conflict:${result.operation}:${result.conflict}:${result.conflictFiles?.join(",")}`)(),
    onActionSuccess: probe("success"),
    testID: state.id,
  });
  const handlers = {
    copy: () => actions.copySha(commitEntry),
    branch: () => actions.openCreateBranch(commitEntry),
    checkout: () => actions.checkout(commitEntry),
    "cherry-pick": () => actions.cherryPick(commitEntry),
    revert: () => actions.revert(commitEntry),
    soft: () => actions.reset(commitEntry, "soft"),
    mixed: () => actions.reset(commitEntry, "mixed"),
    hard: () => actions.reset(commitEntry, "hard"),
  };
  if (state.opens) handlers[state.opens]();
  return (
    <>
      <View testID={`${state.id}-frame`} class="flex-row flex-wrap gap-2 p-4" style={{ width: state.width, maxWidth: "100%" }}>
        {fixtureActions.map(({ action, key }) => (
          <Button
            testID={`${state.id}-trigger-${action}`}
            size="sm"
            variant="ghost"
            label={t(key)}
            disabled={action !== "copy" && (!actions.canMutate || actions.busyHash !== null)}
            onPress={handlers[action]}
          />
        ))}
      </View>
      {actions.dialogs}
      <Toaster
        rtl={state.direction === "rtl"}
        closeLabel={t("dialog.common.actions.close")}
        testIDs={{ "toast-1": `${state.id}-toast` }}
      />
    </>
  );
}

export function UseCommitActionsFixture() {
  const state = commitActionsState(String(host.params.state ?? host.params.unit ?? ""));
  const ready = signal(state.direction === "ltr");
  if (!ready()) void showLocale("ar").then(() => ready.set(true));

  return (
    <View testID="fixture" class="w-full flex-1 bg-background text-foreground antialiased" style={{ direction: state.direction }}>
      {ready() ? <CommitActionsFrame state={state} /> : null}
    </View>
  );
}
