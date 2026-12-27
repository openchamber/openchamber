import { effect, signal, Text, View, windowSize } from "nsh";
import type { Session } from "@/lib/opencode/model";
import type { WorktreeMetadata } from "@/types/worktree";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DirectoryExplorerDialog } from "./directory-explorer-dialog";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";

export type SessionDeleteDialog = {
  mode: "session" | "worktree";
  sessions: readonly Session[];
  dateLabel?: string;
  worktree?: WorktreeMetadata | null;
};

export type SessionDeleteConfirmation =
  | { mode: "session"; sessionIds: string[]; dateLabel?: string }
  | {
      mode: "worktree";
      sessionIds: string[];
      worktree: WorktreeMetadata;
      deleteLocalBranch: boolean;
      deleteRemoteBranch: boolean;
      keepSessions: boolean;
      discardChanges: boolean;
    };

export type SessionDialogsProps = {
  deleteDialog?: SessionDeleteDialog | null;
  directoryDialogOpen?: boolean;
  onDirectoryDialogOpenChange?: (open: boolean) => void;
  onCloseDeleteDialog?: () => void;
  onConfirmDelete?: (confirmation: SessionDeleteConfirmation) => Promise<boolean>;
  deleteDialogSummaries?: readonly { session: Session; metadata: WorktreeMetadata }[];
  worktreeDisplayPath?: string;
  uncommittedCheck?: "checking" | "clean" | "dirty" | "failed";
  unpushedSubmodules?: readonly string[];
  canDeleteBranch?: boolean;
  canRemoveRemoteBranches?: boolean;
  keepSessionCount?: number;
  showDeletionDialog?: boolean;
  setShowDeletionDialog?: (show: boolean) => void;
  useMobileOverlay?: boolean;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const TILE = "rounded-lg bg-oc-tile p-3";

function DeleteOption(props: {
  testID?: string;
  label: string;
  pressed: boolean;
  disabled?: boolean;
  small?: boolean;
  onPress: () => void;
}) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: props.pressed, disabled: props.disabled === true }}
      disabled={props.disabled}
      onPress={props.onPress}
      class={cx(
        "shrink-0 flex-row items-center text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-ring",
        props.small ? "gap-1.5 focus-visible:ring-1" : "gap-2 rounded-md px-2 py-1 focus-visible:ring-2 transition-colors",
        props.disabled && "opacity-60",
      )}
    >
      <Icon name={props.pressed ? "checkbox" : "checkbox-blank"} class={cx("size-4", props.pressed && "text-primary")} />
      <Text class={props.small ? META : "text-[14px] leading-[20px]"}>{props.label}</Text>
    </View>
  );
}

export function SessionDialogs(props: SessionDialogsProps = {}) {
  const local = signal(false);
  const remote = signal(false);
  const keep = signal(false);
  const processing = signal(false);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const request = () => props.deleteDialog;
  const worktree = () => request()?.mode === "worktree";
  const sessions = () => request()?.sessions ?? [];
  const target = () => request()?.worktree ?? props.deleteDialogSummaries?.[0]?.metadata;
  const check = () => props.uncommittedCheck ?? "checking";
  const unpushed = () => check() === "checking" ? [] : props.unpushedSubmodules ?? [];
  const keepCount = () => props.keepSessionCount ?? 0;
  const keepSessions = () => keep() && keepCount() > 0;
  const remoteAvailable = () => Boolean(props.canDeleteBranch && props.canRemoveRemoteBranches);
  effect(() => {
    request();
    local.set(false);
    remote.set(false);
    keep.set(false);
  });
  effect(() => {
    if (!remoteAvailable()) remote.set(false);
  });
  const close = () => {
    if (!processing()) props.onCloseDeleteDialog?.();
  };
  const confirm = async () => {
    const current = request();
    if (!current || !props.onConfirmDelete || processing()) return;
    const sessionIds = current.sessions.map(({ id: sessionId }) => sessionId);
    if (current.mode === "worktree") {
      if (check() === "checking") return;
      const selected = target();
      if (!selected) {
        toast.error(t("sessions.sidebar.sessionDialogs.worktree.errorRemoveTitle"), {
          description: t("sessions.sidebar.dialogs.deleteResult.tryAgain"),
        });
        return;
      }
      void props.onConfirmDelete({
        mode: "worktree",
        sessionIds,
        worktree: selected,
        deleteLocalBranch: local() && props.canDeleteBranch === true,
        deleteRemoteBranch: remote() && remoteAvailable(),
        keepSessions: keepSessions(),
        discardChanges: check() !== "clean" || unpushed().length > 0,
      }).catch(() => toast.error(t("sessions.sidebar.sessionDialogs.worktree.errorRemoveTitle")));
      close();
      return;
    }
    processing.set(true);
    try {
      const deleted = await props.onConfirmDelete({ mode: "session", sessionIds, dateLabel: current.dateLabel });
      if (deleted && request() === current) props.onCloseDeleteDialog?.();
    } catch {
      toast.error(t("sessions.sidebar.session.delete.error"));
    } finally {
      processing.set(false);
    }
  };

  const title = () => worktree()
    ? t("sessions.sidebar.sessionDialogs.actions.deleteWorktree")
    : sessions().length === 1
      ? t("sessions.sidebar.dialogs.deleteSession.titleAction")
      : t("sessions.sidebar.dialogs.deleteSessions.titleAction");

  const description = () => {
    const current = request();
    if (!current) return "";
    const count = current.sessions.length;
    if (current.mode === "worktree") {
      if (keepSessions()) {
        return keepCount() === 1
          ? t("sessions.sidebar.dialogs.worktreeDelete.descriptionOneLinkedKept", { count: keepCount() })
          : t("sessions.sidebar.dialogs.worktreeDelete.descriptionManyLinkedKept", { count: keepCount() });
      }
      if (count === 0) return t("sessions.sidebar.dialogs.worktreeDelete.descriptionNoLinked");
      return count === 1
        ? t("sessions.sidebar.dialogs.worktreeDelete.descriptionOneLinked", { count })
        : t("sessions.sidebar.dialogs.worktreeDelete.descriptionManyLinked", { count });
    }
    const { dateLabel } = current;
    if (count === 1) {
      return dateLabel
        ? t("sessions.sidebar.dialogs.sessionDelete.descriptionOneWithDate", { dateLabel })
        : t("sessions.sidebar.dialogs.sessionDelete.descriptionOne");
    }
    return dateLabel
      ? t("sessions.sidebar.dialogs.sessionDelete.descriptionManyWithDate", { count, dateLabel })
      : t("sessions.sidebar.dialogs.sessionDelete.descriptionMany", { count });
  };

  const body = () => (
    <View testID={id("body")} class={worktree() ? "gap-3" : "gap-2"}>
      {sessions().length > 0 ? (
        <View testID={id("sessions")} class={cx(TILE, worktree() ? "gap-2" : "gap-1.5")}>
          {worktree() ? (
            <View class="flex-row items-center gap-2">
              <Text class={`${META} font-medium text-foreground`}>
                {sessions().length === 1 ? t("sessions.sidebar.sessionDialogs.linkedSessionSingle") : t("sessions.sidebar.sessionDialogs.linkedSessionPlural")}
              </Text>
              <Text class={cx(MICRO, "text-muted-foreground")}>{String(sessions().length)}</Text>
            </View>
          ) : null}
          <View class={worktree() ? "gap-1" : "gap-0.5"}>
            {sessions().slice(0, 5).map((session) => (
              <View testID={id(`session-${session.id}`)} class={worktree() ? "flex-row items-center gap-2 rounded-md px-2.5 py-1.5" : ""}>
                {worktree() ? <Text accessibilityElementsHidden class="text-[14px] leading-[20px] text-muted-foreground">•</Text> : null}
                <Text class={cx("min-w-0 truncate text-muted-foreground", worktree() ? "text-[14px] leading-[20px]" : MICRO)} style={{ writingDirection: "auto", textAlign: "start" }}>
                  {session.title || t("sessions.sidebar.session.untitled")}
                </Text>
              </View>
            ))}
            {sessions().length > 5 ? (
              <Text testID={id("more")} class={cx("text-muted-foreground", worktree() ? "px-2.5 py-1 text-[12px] leading-[16px]" : MICRO)}>
                {t("sessions.sidebar.dialogs.sessionList.more", { count: sessions().length - 5 })}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
      {worktree() ? (
        <View testID={id("worktree")} class={`${TILE} gap-2`}>
          <View class="flex-row items-center gap-2">
            <Icon name="worktree" class="size-4 text-muted-foreground" />
            <Text class={`${META} font-medium text-foreground`}>{t("sessions.sidebar.sessionDialogs.worktree.label")}</Text>
            {target()?.label ? <Text class={`${MICRO} text-muted-foreground`}>{target()?.label ?? ""}</Text> : null}
          </View>
          <Text class={`${MICRO} break-all text-muted-foreground`}>
            {target() ? props.worktreeDisplayPath ?? target()?.path ?? "" : t("sessions.sidebar.sessionDialogs.worktree.pathUnavailable")}
          </Text>
          {check() === "dirty" ? <Text class={`${MICRO} text-status-warning`}>{t("sessions.sidebar.sessionDialogs.worktree.uncommittedWarning")}</Text> : null}
          {check() === "failed" ? <Text class={`${MICRO} text-status-warning`}>{t("sessions.sidebar.sessionDialogs.worktree.uncommittedCheckFailedWarning")}</Text> : null}
          {unpushed().length > 0 ? <Text class={`${MICRO} text-status-warning`}>{t("sessions.sidebar.sessionDialogs.worktree.unpushedSubmodulesWarning", { paths: unpushed().join(", ") })}</Text> : null}
        </View>
      ) : (
        <View testID={id("note")} class={TILE}>
          <Text class={`${META} text-muted-foreground`}>{t("sessions.sidebar.sessionDialogs.delete.note")}</Text>
        </View>
      )}
    </View>
  );

  const actions = () => (
    <View testID={id("actions")} class="w-full flex-row items-center justify-between gap-3">
      {worktree() ? (
        <View class="items-start gap-1">
          {keepCount() > 0 ? <DeleteOption testID={id("keep")} label={t("sessions.sidebar.sessionDialogs.actions.keepSessions")} pressed={keepSessions()} disabled={processing()} onPress={() => keep.set(!keep())} /> : null}
          {props.canDeleteBranch ? <DeleteOption testID={id("local")} label={t("sessions.sidebar.sessionDialogs.actions.deleteLocalBranch")} pressed={local()} disabled={processing()} onPress={() => local.set(!local())} /> : null}
          {remoteAvailable()
            ? <DeleteOption testID={id("remote")} label={t("sessions.sidebar.sessionDialogs.actions.deleteRemoteBranch")} pressed={remote()} disabled={processing()} onPress={() => remote.set(!remote())} />
            : props.canDeleteBranch ? <Text class="text-[12px] leading-[16px] text-muted-foreground">{t("sessions.sidebar.sessionDialogs.actions.remoteBranchInfoUnavailable")}</Text> : null}
        </View>
      ) : (
        <DeleteOption
          testID={id("never-ask")}
          label={t("sessions.sidebar.dialogs.neverAsk")}
          pressed={props.showDeletionDialog === false}
          small
          onPress={() => props.setShowDeletionDialog?.(props.showDeletionDialog === false)}
        />
      )}
      <View class="flex-row items-center gap-2">
        <Button testID={id("cancel")} variant="ghost" label={t("sessions.sidebar.dialogs.cancel")} disabled={processing()} onPress={close} />
        <Button
          testID={id("confirm")}
          variant="destructive"
          label={processing()
            ? t("sessions.sidebar.sessionDialogs.actions.deleting")
            : worktree() && check() === "failed" ? t("sessions.sidebar.sessionDialogs.actions.deleteAnyway") : title()}
          disabled={processing() || (worktree() && check() === "checking")}
          onPress={() => { void confirm(); }}
        />
      </View>
    </View>
  );

  return (
    <>
      {props.useMobileOverlay ? (
        <MobileOverlayPanel open={Boolean(request())} onClose={close} title={title()} testID={props.testID} footer={actions()}>
          {request() ? (
            <View class="gap-2 pb-2">
              <Text testID={id("description")} class={`${META} text-muted-foreground`}>{description()}</Text>
              {body()}
            </View>
          ) : null}
        </MobileOverlayPanel>
      ) : (
        <Dialog open={Boolean(request())} onOpenChange={(open) => { if (!open) close(); }}>
          <DialogContent ownScroll={worktree()} testID={props.testID} role="dialog" closeOnEscape={!processing()} closeOnBackdropPress={!processing()} class={worktree() ? `max-w-xl max-h-[${Math.round(windowSize().height * 0.7)}px] gap-3` : "max-w-[520px] gap-6 pb-2"}>
            <DialogHeader>
              <DialogTitle testID={id("title")} icon={worktree() ? "delete-bin" : undefined}>{title()}</DialogTitle>
              <DialogDescription testID={id("description")}>{description()}</DialogDescription>
            </DialogHeader>
            {request() ? worktree() ? (
              <ScrollableOverlay outerClass="shrink" class="min-h-0 shrink" fillContainer={false} disableHorizontal>
                {body()}
              </ScrollableOverlay>
            ) : body() : null}
            <DialogFooter class="mt-2 gap-2 pb-1 pt-1">{actions()}</DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      <DirectoryExplorerDialog open={props.directoryDialogOpen === true} onOpenChange={(open: boolean) => props.onDirectoryDialogOpenChange?.(open)} />
    </>
  );
}
