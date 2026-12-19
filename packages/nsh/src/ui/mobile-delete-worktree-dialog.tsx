import { batch, computed, effect, signal, Text, View } from "nsh";

import type { ProjectRef } from "@/lib/worktrees/worktreeManager";
import type { UncommittedChangesCheck } from "@/lib/worktrees/worktreeStatus";
import type { WorktreeMetadata } from "@/types/worktree";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { Switch } from "./switch";
import { toast } from "./toast";

export type WorktreeRemovalRequest = {
  project: ProjectRef;
  worktree: WorktreeMetadata;
  sessionIds: readonly string[];
  keepInProject: boolean;
  discardChanges: boolean;
  deleteLocalBranch: boolean;
  deleteRemoteBranch: boolean;
  remoteName?: string;
};

export type MobileDeleteWorktreeDialogProps = {
  open: boolean;
  project: ProjectRef;
  worktree: WorktreeMetadata | null;
  onClose: () => void;
  onDeleted?: () => void;
  worktreeStatus?: { outcome: UncommittedChangesCheck["outcome"]; unpushedSubmodules?: readonly string[]; remoteName?: string | null };
  canDeleteBranch?: boolean;
  linkedSessionIds?: readonly string[];
  removeWorktreeInBackground?: (request: WorktreeRemovalRequest) => Promise<boolean>;
  testID?: string;
};

function WorktreeOption(props: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <View
      testID={props.testID ? `${props.testID}-row` : undefined}
      class={`min-h-11 flex-row items-center justify-between gap-3 rounded-[9px] bg-oc-tile px-3${props.disabled ? " opacity-50" : ""}`}
      focusable={false}
      onPress={props.disabled ? undefined : () => props.onChange(!props.checked)}
    >
      <Text class="shrink text-start text-[16px] leading-[23px] font-medium text-foreground">{props.label}</Text>
      <Switch testID={props.testID} label={props.label} checked={props.checked} onChange={props.onChange} disabled={props.disabled} />
    </View>
  );
}

export function MobileDeleteWorktreeDialog(props: MobileDeleteWorktreeDialogProps) {
  const keepSessions = signal(false);
  const deleteLocalBranch = signal(false);
  const deleteRemoteBranch = signal(false);
  let submitted = false;
  const activePath = computed(() => props.open ? props.worktree?.path : undefined);
  effect(() => {
    activePath();
    submitted = false;
    batch(() => {
      keepSessions.set(false);
      deleteLocalBranch.set(false);
      deleteRemoteBranch.set(false);
    });
  });

  const outcome = () => props.worktreeStatus?.outcome ?? "checking";
  const unpushed = () => props.worktreeStatus?.unpushedSubmodules ?? [];
  const remoteName = () => props.worktreeStatus?.remoteName?.trim() || undefined;
  const count = () => props.linkedSessionIds?.length ?? 0;
  const disabled = () => outcome() === "checking" || !props.removeWorktreeInBackground;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const confirm = () => {
    const { open, worktree, project, removeWorktreeInBackground, onDeleted, onClose } = props;
    if (!open || !worktree || !removeWorktreeInBackground || disabled() || submitted) return;
    const sessionIds = [...(props.linkedSessionIds ?? [])];
    const remote = remoteName();
    submitted = true;
    const request: WorktreeRemovalRequest = {
      project,
      worktree,
      sessionIds,
      keepInProject: sessionIds.length > 0 && keepSessions(),
      discardChanges: outcome() !== "clean" || unpushed().length > 0,
      deleteLocalBranch: props.canDeleteBranch === true && deleteLocalBranch(),
      deleteRemoteBranch: props.canDeleteBranch === true && remote !== undefined && deleteRemoteBranch(),
      remoteName: remote,
    };
    const remove = async () => {
      let removed: boolean;
      try {
        removed = await removeWorktreeInBackground(request);
      } catch (error) {
        toast.error(t("sessions.sidebar.sessionDialogs.worktree.errorRemoveTitle"), {
          description: error instanceof Error ? error.message : t("sessions.sidebar.dialogs.deleteResult.tryAgain"),
        });
        return;
      }
      if (removed) onDeleted?.();
    };
    void remove();
    onClose();
  };

  return () => props.worktree && (
    <MobileOverlayPanel
      open={props.open}
      onClose={props.onClose}
      title={t("mobile.projectEdit.deleteWorktreeTitle")}
      closeLabel={t("dialog.common.actions.close")}
      footer={(
        <View class="flex-row gap-2">
          <Button
            testID={id("cancel")}
            variant="ghost"
            class="flex-1"
            label={t("projectEditDialog.actions.cancel")}
            onPress={props.onClose}
          />
          <Button
            testID={id("confirm")}
            variant="destructive"
            class="flex-1"
            disabled={disabled()}
            onPress={confirm}
            label={outcome() === "failed"
              ? t("sessions.sidebar.sessionDialogs.actions.deleteAnyway")
              : t("mobile.projectEdit.deleteWorktreeConfirmButton")}
          />
        </View>
      )}
    >
      <View testID={props.testID} class="gap-4 px-1 py-1">
        <Text class="text-start text-[16px] leading-[24px] text-foreground">
          {t("mobile.projectEdit.deleteWorktreeConfirm", { name: props.worktree.branch || props.worktree.label || props.worktree.path })}
        </Text>
        {outcome() === "dirty" || outcome() === "failed" ? (
          <View testID={id("warning")} class="rounded-[9px] bg-status-warning-background px-3 py-2.5">
            <Text class="text-start text-[16px] leading-[23px] text-foreground">
              {outcome() === "dirty"
                ? t("mobile.projectEdit.deleteWorktreeDirty")
                : t("sessions.sidebar.sessionDialogs.worktree.uncommittedCheckFailedWarning")}
            </Text>
          </View>
        ) : null}
        {unpushed().length > 0 ? (
          <View testID={id("submodules-warning")} class="rounded-[9px] bg-status-warning-background px-3 py-2.5">
            <Text class="text-start text-[16px] leading-[23px] text-foreground">
              {t("sessions.sidebar.sessionDialogs.worktree.unpushedSubmodulesWarning", { paths: unpushed().join(", ") })}
            </Text>
          </View>
        ) : null}
        {count() > 0 ? (
          <Text testID={id("sessions-note")} class="text-start text-[16px] leading-[23px] text-muted-foreground">
            {keepSessions()
              ? t("mobile.projectEdit.deleteWorktreeKeepNote", { count: count() })
              : t("mobile.projectEdit.deleteWorktreeArchiveNote", { count: count() })}
          </Text>
        ) : null}
        {count() > 0 || props.canDeleteBranch ? (
          <View class="gap-2">
            {count() > 0 ? (
              <WorktreeOption testID={id("keep")} label={t("sessions.sidebar.sessionDialogs.actions.keepSessions")} checked={keepSessions()} onChange={keepSessions.set} />
            ) : null}
            {props.canDeleteBranch ? (
              <>
                <WorktreeOption testID={id("local")} label={t("mobile.projectEdit.deleteLocalBranch")} checked={deleteLocalBranch()} onChange={deleteLocalBranch.set} />
                <WorktreeOption testID={id("remote")} label={t("mobile.projectEdit.deleteRemoteBranch")} checked={deleteRemoteBranch()} onChange={deleteRemoteBranch.set} disabled={!remoteName()} />
              </>
            ) : null}
          </View>
        ) : null}
      </View>
    </MobileOverlayPanel>
  );
}
