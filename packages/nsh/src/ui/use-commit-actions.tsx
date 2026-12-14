import { batch, signal, View } from "nsh";

import type { GitAPI, GitLogEntry } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Input } from "./input/input";
import { toast } from "./toast";

export interface CommitConflictResult {
  conflict: boolean;
  conflictFiles?: string[];
  operation: "cherry-pick" | "revert" | "merge" | "rebase";
}

type CommitGit = Partial<Pick<GitAPI, "checkoutCommit" | "createBranch" | "cherryPick" | "revertCommit" | "resetToCommit">>;
type ResetMode = "soft" | "mixed" | "hard";
type CommitActionCallbacks = {
  onConflict?: (result: CommitConflictResult) => void;
  onActionSuccess?: () => void;
};

const checkoutKey = "gitView.history.actions.checkout";
const cherryPickKey = "gitView.history.actions.cherryPick";
const revertKey = "gitView.history.actions.revert";
const resetKey = "gitView.history.actions.reset";
const branchKey = "gitView.history.actions.createBranch";
type ConfirmationTitle = typeof checkoutKey | typeof cherryPickKey | typeof revertKey | typeof resetKey;
const resetMessages = {
  soft: "gitView.history.actions.resetSoftConfirm",
  mixed: "gitView.history.actions.resetMixedConfirm",
  hard: "gitView.history.actions.resetHardConfirm",
} as const;

export function useCommitActions(options: CommitActionCallbacks & {
  directory: string | undefined;
  onCopyHash: (hash: string) => void;
  git?: CommitGit;
  testID?: string;
}) {
  const id = (part: string) => options.testID ? `${options.testID}-${part}` : undefined;
  const confirmDialog = useConfirmDialog({
    get cancel() {
      return t("dialog.common.actions.cancel");
    },
  }, id("confirm"));
  const branchDialogHash = signal<string | null>(null);
  const newBranchName = signal("");
  const busyHash = signal<string | null>(null);

  const clearBranchDialog = () => batch(() => {
    branchDialogHash.set(null);
    newBranchName.set("");
  });

  async function runAction(hash: string, errorKey: ConfirmationTitle | typeof branchKey, run: () => Promise<void>) {
    if (busyHash() !== null) return;
    busyHash.set(hash);
    try {
      await run();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t(errorKey));
    } finally {
      busyHash.set(null);
    }
  }

  function reportSuccess(message: string, onActionSuccess?: () => void) {
    toast.success(message);
    onActionSuccess?.();
  }

  function reportResult(
    result: { conflict?: boolean; conflictFiles?: string[] },
    operation: "cherry-pick" | "revert",
    message: string,
    { onActionSuccess, onConflict }: CommitActionCallbacks,
  ) {
    if (result.conflict) {
      onConflict?.({ conflict: true, conflictFiles: result.conflictFiles, operation });
      return;
    }
    reportSuccess(message, onActionSuccess);
  }

  async function confirmAction(
    hash: string,
    title: ConfirmationTitle,
    message: string,
    run: () => Promise<void>,
    destructive = false,
    action = t("gitView.history.actions.confirmButton"),
  ) {
    if (busyHash() !== null) return;
    if (await confirmDialog.confirm({ title: t(title), message, action, destructive })) {
      await runAction(hash, title, run);
    }
  }

  async function submitBranch(value: string) {
    const { directory, git, onActionSuccess } = options;
    const createBranch = git?.createBranch;
    const hash = branchDialogHash();
    const name = value.trim();
    if (!directory || !hash || !name || !createBranch) return;
    await runAction(hash, branchKey, async () => {
      await createBranch.call(git, directory, name, hash);
      toast.success(t(branchKey));
      clearBranchDialog();
      onActionSuccess?.();
    });
  }

  const dialogs = (
    <>
      {confirmDialog.dialog}
      <Dialog
        open={branchDialogHash() !== null}
        onOpenChange={(open) => {
          if (!open) clearBranchDialog();
        }}
      >
        <DialogContent testID={id("branch")} class="max-w-sm">
          <DialogHeader testID={id("branch-header")}>
            <DialogTitle testID={id("branch-title")}>{t(branchKey)}</DialogTitle>
            <DialogDescription testID={id("branch-description")}>
              {branchDialogHash()?.slice(0, 8) ?? ""}
            </DialogDescription>
          </DialogHeader>
          <View testID={id("branch-form")} class="gap-3">
            <Input
              testID={id("branch-name")}
              autoFocus
              value={newBranchName()}
              onChange={(value) => newBranchName.set(value)}
              onSubmit={(value) => void submitBranch(value)}
              placeholder={t("gitView.history.actions.createBranchPlaceholder")}
            />
            <DialogFooter testID={id("branch-footer")}>
              <Button
                testID={id("branch-cancel")}
                variant="ghost"
                size="sm"
                label={t("gitView.history.actions.cancelButton")}
                onPress={clearBranchDialog}
              />
              <Button
                testID={id("branch-submit")}
                size="sm"
                disabled={!newBranchName().trim() || busyHash() !== null}
                label={t("gitView.history.actions.createBranchConfirm")}
                onPress={() => void submitBranch(newBranchName())}
              />
            </DialogFooter>
          </View>
        </DialogContent>
      </Dialog>
    </>
  );

  return {
    get busyHash() { return busyHash(); },
    get canMutate() { return Boolean(options.directory); },
    copySha: (entry: GitLogEntry) => options.onCopyHash(entry.hash),
    checkout: (entry: GitLogEntry) => {
      const { directory, git, onActionSuccess } = options;
      const checkoutCommit = git?.checkoutCommit;
      if (!directory || !checkoutCommit) return;
      void confirmAction(entry.hash, checkoutKey, t("gitView.history.actions.checkoutConfirm"), async () => {
        await checkoutCommit.call(git, directory, entry.hash);
        reportSuccess(t("gitView.history.actions.detachedHead"), onActionSuccess);
      }, true);
    },
    openCreateBranch: (entry: GitLogEntry) => batch(() => {
      newBranchName.set("");
      branchDialogHash.set(entry.hash);
    }),
    cherryPick: (entry: GitLogEntry) => {
      const { directory, git, onActionSuccess, onConflict } = options;
      const cherryPick = git?.cherryPick;
      if (!directory || !cherryPick) return;
      void confirmAction(entry.hash, cherryPickKey, t("gitView.history.actions.cherryPickConfirm"), async () => {
        const result = await cherryPick.call(git, directory, entry.hash);
        reportResult(result, "cherry-pick", t(cherryPickKey), { onActionSuccess, onConflict });
      });
    },
    revert: (entry: GitLogEntry) => {
      const { directory, git, onActionSuccess, onConflict } = options;
      const revertCommit = git?.revertCommit;
      if (!directory || !revertCommit) return;
      void confirmAction(entry.hash, revertKey, t("gitView.history.actions.revertConfirm"), async () => {
        const result = await revertCommit.call(git, directory, entry.hash);
        reportResult(result, "revert", t(revertKey), { onActionSuccess, onConflict });
      });
    },
    reset: (entry: GitLogEntry, mode: ResetMode) => {
      const { directory, git, onActionSuccess } = options;
      const resetToCommit = git?.resetToCommit;
      if (!directory || !resetToCommit) return;
      const hard = mode === "hard";
      void confirmAction(
        entry.hash,
        resetKey,
        t(resetMessages[mode]),
        async () => {
          await resetToCommit.call(git, directory, entry.hash, mode, hard);
          reportSuccess(t(resetKey), onActionSuccess);
        },
        hard,
        hard ? t("gitView.history.actions.resetHardConfirmButton") : t("gitView.history.actions.confirmButton"),
      );
    },
    get hasCheckout() { return Boolean(options.git?.checkoutCommit); },
    get hasCreateBranch() { return Boolean(options.git?.createBranch); },
    get hasCherryPick() { return Boolean(options.git?.cherryPick); },
    get hasRevert() { return Boolean(options.git?.revertCommit); },
    get hasReset() { return Boolean(options.git?.resetToCommit); },
    dialogs,
  };
}

export type CommitActionsController = ReturnType<typeof useCommitActions>;
