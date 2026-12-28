import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import type { ComposerReferenceHandoff } from "@/components/chat/composer/pendingComposerReferences";
import { REFERENCE_META_TEXT, referenceNumberLabel } from "@/components/references/referencePickerItems";
import type { ReferencePickerItem, ReferencePickerSelection } from "@/components/references/referencePickerItems";
import { branchActionPayload, branchActionsFor } from "@/components/sourceBoard/branchAction";
import { landsWithIt, mergeChoiceOf } from "@/components/sourceBoard/mergeChoice";
import type { RememberedMergeMethod } from "@/components/views/git/mergeMethodPreference";
import type { PullRequestStack, RepositoryChangeRequestReference, SourceControlReadContext } from "@/lib/api/types";
import { formatChangeRequestReference } from "@/lib/source-control/providers/terminology";
import type { ChangeRequestSubmitRequirement, SourceControlCapabilities } from "@/lib/source-control/types";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { useConfirmDialog } from "./confirm-dialog";
import { DiffViewIcon } from "./diff-icon";
import { DropdownMenu, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { TooltipContent, TooltipView } from "./tooltip";
import type { WritePhase, SourceBoardRuntime } from "./source-board-model";
import { descriptorOf, mutationKey } from "./source-board-model";

export type { SourceBoardRuntime } from "./source-board-model";
export { SourceBoardStateMenuItems } from "./source-board-state-menu";

export type SourceBoardProject = { id: string; path: string };

export type SourceBoardWrite = WritePhase | "base";

export type SourceBoardLiveMerge = {
  state: string;
  isInMergeQueue?: boolean;
  mergeQueueEntry?: { position: number } | null;
  autoMergeRequest?: unknown;
};

const MERGE_METHOD_LABELS = {
  squash: "gitView.pr.mergeMethod.squash",
  merge: "gitView.pr.mergeMethod.merge",
  rebase: "gitView.pr.mergeMethod.rebase",
  submit: "gitView.pr.mergeMethod.submit",
} as const;

const MERGE_METHOD_KEYS = {
  merge: "sourceBoard.merge.method.merge",
  squash: "sourceBoard.merge.method.squash",
  rebase: "sourceBoard.merge.method.rebase",
  submit: "sourceBoard.merge.method.submit",
} as const;

const isStackable = (pull: RepositoryChangeRequestReference): boolean =>
  !pull.headRepo ||
  (pull.headRepo.owner.toLowerCase() === pull.sourceRepo.owner.toLowerCase() && pull.headRepo.repo.toLowerCase() === pull.sourceRepo.repo.toLowerCase());

const selectionOf = (item: ReferencePickerItem): ReferencePickerSelection =>
  item.source === "tracker" ? item : { source: "repository", reference: item.reference, includeDiff: false };

const withTooltip = (label: string) => (
  <TooltipContent side="top" sideOffset={6}>
    {label}
  </TooltipContent>
);

function ActionButton(props: {
  icon: IconName;
  label: string;
  tooltip: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  return () => (
    <TooltipView tooltip={withTooltip(props.tooltip)}>
      <Button testID={props.testID} size="sm" variant="outline" onPress={props.onPress} disabled={props.busy === true || props.disabled === true}>
        <Icon name={props.busy ? "loader-4" : props.icon} class={props.busy ? "size-3.5 animate-spin motion-reduce:animate-none" : "size-3.5"} />
        <Text>{props.label}</Text>
      </Button>
    </TooltipView>
  );
}

export type SourceBoardActionsProps = {
  item: ReferencePickerItem;
  project: SourceBoardProject | null;
  context: SourceControlReadContext | null;
  onStartWorktree: (project: SourceBoardProject, selection: ReferencePickerSelection) => void;
  onChanged: () => void | Promise<void>;
  startIn?: JSX.Element;
  onLeave?: () => void;
  worktreeAvailable: boolean;
  stack?: PullRequestStack | null;
  onStartOnTop?: (pull: RepositoryChangeRequestReference) => void;
  submitRequirements?: ChangeRequestSubmitRequirement[];
  submitRequirementsUnreadable?: boolean;
  mergeable?: boolean | null;
  branchWriteAccess?: boolean;
  runtime?: SourceBoardRuntime;
  busy?: SourceBoardWrite | null;
  liveMerge?: SourceBoardLiveMerge | null;
  capabilities?: SourceControlCapabilities | null;
  currentSessionTitle?: string | null;
  testID?: string;
};

export function SourceBoardActions(props: SourceBoardActionsProps) {
  const confirmation = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, props.testID ? `${props.testID}-confirm` : undefined);
  const chosenMethod = signal<RememberedMergeMethod>(props.runtime?.readMergeMethod?.() ?? "squash");
  const currentSessionId = () => useSessionUIStore((state) => (state.newSessionDraft?.open ? null : state.currentSessionId));
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const attachMenuOpen = signal(false);
  const mergeMenuOpen = signal(false);

  return () => {
    const runtime = props.runtime;
    const readContext = props.context;
    const context = readContext?.linked ? null : readContext;
    const item = props.item;
    const pull = item.source === "repository" && item.reference.kind === "pull" ? item.reference : null;
    const descriptor = descriptorOf(runtime, pull?.provider);
    const openPull = pull && pull.state === "open" ? pull : null;
    const busy = props.busy ?? null;
    const pinReadBack = () => {
      const { onChanged } = props;
      return () => Promise.resolve(onChanged()).catch(() => undefined);
    };
    const liveMerge = openPull && context ? props.liveMerge ?? null : null;
    const waitingMerge = liveMerge?.state === "open" && (liveMerge.isInMergeQueue || Boolean(liveMerge.autoMergeRequest));
    const waitingLabel = liveMerge?.isInMergeQueue
      ? liveMerge.mergeQueueEntry?.position != null
        ? t("sourceBoard.merge.queuePosition", { position: liveMerge.mergeQueueEntry.position })
        : t("sourceBoard.merge.inQueue")
      : t("sourceBoard.merge.autoMerge");
    const capabilities = openPull && context ? props.capabilities ?? null : null;
    const sessionId = currentSessionId();

    const attach = (target: ComposerReferenceHandoff) => runtime?.attachToComposer?.(selectionOf(item), target);
    const startSession = () => {
      const project = props.project;
      if (!project) return;
      useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: project.path });
      props.onLeave?.();
      const { workDraftId } = useSessionUIStore.getState().newSessionDraft;
      if (workDraftId) attach({ kind: "draft", workDraftId, runtimeKey: getRuntimeKey() });
    };
    const attachToCurrentSession = () => {
      if (!sessionId) return;
      useUIStore.getState().closeMainSurfaces();
      props.onLeave?.();
      attach({ kind: "session", sessionId });
    };

    const choice = mergeChoiceOf({
      allowed: capabilities?.mergeChangeRequests ? capabilities.mergeMethods ?? [] : [],
      remembered: chosenMethod(),
      checksRequirements: descriptor.features.submitRequirements,
      requirements: props.submitRequirements,
      requirementsUnreadable: props.submitRequirementsUnreadable ?? false,
      mergeable: props.mergeable ?? null,
    });
    const { methods: mergeMethods, method: mergeMethod, unmet, hold: submitHold, blocked: submitBlocked } = choice;
    const chooseMergeMethod = (value: string) => {
      const method = mergeMethods.find((candidate) => candidate === value);
      if (!method || method === "submit") return;
      chosenMethod.set(method);
      runtime?.rememberMergeMethod?.(method);
    };
    const submits = mergeMethod === "submit";
    const reference = pull ? formatChangeRequestReference(descriptor, pull.number) : "";
    const referenceOf = (number: number) => formatChangeRequestReference(descriptor, number);
    const landsBelow = openPull ? landsWithIt({ stack: props.stack ?? null, number: openPull.number, method: mergeMethod }) : [];
    const submitsBelow =
      submits && landsBelow.length > 0
        ? t(landsBelow.length === 1 ? "sourceBoard.submit.alsoBelow.one" : "sourceBoard.submit.alsoBelow.other", { count: landsBelow.length })
        : null;
    const stackOnTop =
      props.onStartOnTop && openPull && descriptor.features.branchHeads && isStackable(openPull)
        ? () => props.onStartOnTop?.(openPull)
        : null;
    const stackOnTopLabel = t("stacks.actions.newOnTop");
    const claim = (target: RepositoryChangeRequestReference, phase: WritePhase, from?: WritePhase) => runtime?.claimWrite?.(target, phase, from) ?? true;
    const release = (target: RepositoryChangeRequestReference) => runtime?.releaseWrite?.(target);
    const target = (target: RepositoryChangeRequestReference) => ({
      project: { owner: target.sourceRepo.owner, name: target.sourceRepo.repo },
      number: target.number,
      head: target.head,
      base: target.base,
      headSha: target.headSha,
    });

    const merge = async () => {
      if (!openPull || !context || !mergeMethod || submitBlocked || !runtime?.sourceControl) return;
      const readBack = pinReadBack();
      if (!claim(openPull, "confirm")) return;
      try {
        const methodNote = t(MERGE_METHOD_KEYS[mergeMethod], { base: openPull.base });
        const stackNote = submits
          ? submitsBelow
          : landsBelow.length === 0
            ? null
            : landsBelow.length === 1
              ? t("stacks.merge.alsoBelow.one", { reference: referenceOf(landsBelow[0].number) })
              : t("stacks.merge.alsoBelow.other", { count: landsBelow.length, references: landsBelow.map((layer) => referenceOf(layer.number)).join(", ") });
        const approved = await confirmation.confirm({
          title: submitsBelow
            ? t(landsBelow.length === 1 ? "sourceBoard.submit.confirmTitleWithChain.one" : "sourceBoard.submit.confirmTitleWithChain.other", { reference, count: landsBelow.length })
            : descriptor.terminology.changeRequest === "mergeRequest"
              ? t("sourceBoard.merge.confirmTitle.mergeRequest", { reference })
              : t("sourceBoard.merge.confirmTitle.pullRequest", { reference }),
          message: stackNote ? `${stackNote}\n\n${methodNote}` : methodNote,
          action: t(submits ? "gitView.pr.mergeMethod.submit" : "sourceBoard.actions.merge"),
        });
        if (!approved) return;
        claim(openPull, "merge", "confirm");
        try {
          const receipt = await runtime.sourceControl.changeRequestMerge({ ...context, idempotencyKey: mutationKey(runtime), target: target(openPull), method: mergeMethod });
          const { merged, outcome, message } = receipt.result;
          if (merged) runtime.forgetLabelWrite?.(openPull);
          if (merged) runtime.celebrate?.(2 + landsBelow.length);
          if (submits) {
            if (merged) runtime.notify?.success(t("sourceBoard.toast.submitted", { reference }));
            else runtime.notify?.message(t("sourceBoard.toast.notSubmitted", { reference }), message);
          } else if (merged) {
            runtime.notify?.success(
              landsBelow.length === 0
                ? t("sourceBoard.toast.merged", { reference })
                : landsBelow.length === 1
                  ? t("stacks.toast.mergedWithBelow.one", { reference })
                  : t("stacks.toast.mergedWithBelow.other", { reference, count: landsBelow.length }),
            );
          } else if (outcome === "queued") {
            runtime.notify?.message(t("sourceBoard.toast.mergeQueued", { reference }));
          } else if (outcome === "auto-merge") {
            runtime.notify?.message(t("sourceBoard.toast.autoMerge", { reference }));
          } else if (outcome === "merging") {
            runtime.notify?.message(t("sourceBoard.toast.mergeRunning", { reference }), t("sourceBoard.toast.mergeRunningDescription"));
          } else {
            runtime.notify?.message(t("sourceBoard.toast.notMerged", { reference }), message);
          }
        } catch (error) {
          runtime.notify?.error(t(submits ? "sourceBoard.toast.submitFailed" : "sourceBoard.toast.mergeFailed", { reference }), error instanceof Error ? error.message : String(error));
        }
        await readBack();
      } finally {
        release(openPull);
      }
    };

    const changeBranch = async (action: "update" | "rebase") => {
      if (!openPull || !context || !runtime?.sourceControl) return;
      const label = referenceNumberLabel(openPull, descriptor);
      const readBack = pinReadBack();
      if (!claim(openPull, action === "rebase" ? "confirm" : "branch")) return;
      try {
        if (action === "rebase") {
          const approved = await confirmation.confirm({
            title: t("sourceBoard.rebase.confirmTitle", { reference: label, base: openPull.base }),
            message: t("sourceBoard.rebase.confirmMessage"),
            action: t("sourceBoard.actions.rebase"),
          });
          if (!approved) return;
          claim(openPull, "branch", "confirm");
        }
        try {
          const payload = { ...context, idempotencyKey: mutationKey(runtime), ...branchActionPayload(openPull) };
          if (action === "update") await runtime.sourceControl.changeRequestUpdateBranch(payload);
          else await runtime.sourceControl.changeRequestRebase(payload);
          runtime.notify?.success(t(action === "update" ? "sourceBoard.actions.branchUpdated" : "sourceBoard.actions.rebased", { reference: label }));
        } catch (error) {
          runtime.notify?.error(
            t(action === "update" ? "sourceBoard.actions.branchUpdateFailed" : "sourceBoard.actions.rebaseFailed", { reference: label }),
            error instanceof Error ? error.message : String(error),
          );
        }
        await readBack();
      } finally {
        release(openPull);
      }
    };

    const cancelMerge = async () => {
      if (!openPull || !context || !runtime?.sourceControl) return;
      const readBack = pinReadBack();
      if (!claim(openPull, "merge")) return;
      try {
        const receipt = await runtime.sourceControl.changeRequestMerge({
          ...context,
          idempotencyKey: mutationKey(runtime),
          method: chosenMethod(),
          cancel: true,
          target: target(openPull),
        });
        runtime.notify?.success(t(receipt.result.merged ? "sourceBoard.toast.merged" : "sourceBoard.toast.mergeCancelled", { reference }));
      } catch (error) {
        runtime.notify?.error(t("sourceBoard.toast.mergeCancelFailed", { reference }), error instanceof Error ? error.message : String(error));
      }
      try {
        await readBack();
      } finally {
        release(openPull);
      }
    };

    const branchActions = context ? branchActionsFor(openPull, descriptor.features, { waitingMerge: Boolean(waitingMerge), branchWriteAccess: props.branchWriteAccess }) : [];
    const project = props.project;
    const unmetText = unmet.map((requirement) => requirement.name).join(", ");

    return (
      <View testID={props.testID} class="min-h-8 flex-row flex-wrap content-center items-center gap-2">
        <View class="me-auto min-w-0 flex-row items-center gap-2">
          {props.startIn ?? null}
          {waitingMerge ? (
            <>
              <Text testID={id("waiting")} class="text-muted-foreground">{waitingLabel}</Text>
              <ActionButton
                testID={id("cancel-merge")}
                icon="close"
                label={t("sourceBoard.merge.cancel")}
                tooltip={t("contextTooltips.tracker.cancelMerge")}
                onPress={() => void cancelMerge()}
                busy={busy === "merge"}
                disabled={busy !== null}
              />
            </>
          ) : openPull && !openPull.draft && mergeMethod ? (
            <View class="shrink-0 flex-row items-center">
              <TooltipView tooltip={withTooltip(t(submits ? "contextTooltips.tracker.submitTo" : "contextTooltips.tracker.mergeInto", { branch: openPull.base }))}>
                <Button
                  testID={id("merge")}
                  size="sm"
                  variant="outline"
                  class={cx(mergeMethods.length > 1 && "rounded-e-none")}
                  disabled={busy !== null || submitBlocked}
                  onPress={() => void merge()}
                >
                  <Icon name={busy === "merge" ? "loader-4" : "git-merge"} class={busy === "merge" ? "size-3.5 animate-spin motion-reduce:animate-none" : "size-3.5"} />
                  <Text>{t(MERGE_METHOD_LABELS[mergeMethod])}</Text>
                </Button>
              </TooltipView>
              {mergeMethods.length > 1 ? (
                <DropdownMenu
                  testID={id("merge-methods")}
                  open={mergeMenuOpen()}
                  onOpenChange={(open) => mergeMenuOpen.set(open)}
                  align="start"
                  contentClass="w-56"
                  trigger={
                    <TooltipView tooltip={withTooltip(t("contextTooltips.tracker.chooseMergeMethod"))}>
                      <Button
                        testID={id("merge-method")}
                        size="sm"
                        variant="outline"
                        class="rounded-s-none border-s-0 px-1.5"
                        disabled={busy !== null}
                        accessibilityLabel={t("sourceBoard.merge.methodAria")}
                      >
                        <Icon name="arrow-down-s" class="size-3.5" />
                      </Button>
                    </TooltipView>
                  }
                >
                  <DropdownMenuRadioGroup value={mergeMethod} onValueChange={chooseMergeMethod}>
                    {mergeMethods.map((method) => (
                      <DropdownMenuRadioItem testID={id(`merge-method-${method}`)} value={method} label={t(MERGE_METHOD_LABELS[method])} />
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenu>
              ) : null}
            </View>
          ) : null}
          {branchActions.map((branchAction) => {
            const branchLabel = t(branchAction === "update" ? "sourceBoard.actions.updateBranch" : "sourceBoard.actions.rebase");
            return (
              <ActionButton
                testID={id(`branch-${branchAction}`)}
                icon={branchAction === "update" ? "arrow-up-double" : "git-merge"}
                label={branchLabel}
                tooltip={branchLabel}
                onPress={() => void changeBranch(branchAction)}
                busy={busy === "branch"}
                disabled={busy !== null}
              />
            );
          })}
          {openPull && !openPull.draft && unmet.length > 0 ? (
            <Text testID={id("submit-note")} class="min-w-0 max-w-[16rem] truncate whitespace-nowrap text-[12.5px] leading-[18px] text-muted-foreground">
              {t("sourceBoard.submit.needs", { requirements: unmetText })}
            </Text>
          ) : openPull && !openPull.draft && submitHold ? (
            <Text testID={id("submit-note")} class="min-w-0 max-w-[16rem] truncate whitespace-nowrap text-[12.5px] leading-[18px] text-muted-foreground">
              {t(submitHold === "unreadable" ? "sourceBoard.submit.unreadable" : "sourceBoard.submit.notSubmittable")}
            </Text>
          ) : openPull && !openPull.draft && submitsBelow ? (
            <Text testID={id("submit-note")} class="min-w-0 max-w-[16rem] truncate whitespace-nowrap text-[12.5px] leading-[18px] text-muted-foreground">
              {submitsBelow}
            </Text>
          ) : null}
          {stackOnTop && !project ? (
            <ActionButton testID={id("stack-on-top")} icon="stack" label={stackOnTopLabel} tooltip={t("contextTooltips.tracker.startOnTop")} onPress={stackOnTop} />
          ) : null}
        </View>
        {project || sessionId ? (
          <DropdownMenu
            testID={id("attach-menu")}
            open={attachMenuOpen()}
            onOpenChange={(open) => attachMenuOpen.set(open)}
            align="end"
            contentClass="w-64"
            trigger={
              <TooltipView tooltip={<TooltipContent sideOffset={6}>{t("contextTooltips.tracker.chooseAttachTarget")}</TooltipContent>}>
                <Button testID={id("attach")} size="sm" variant="default" class="shrink-0">
                  <Icon name="attachment-2" class="size-3.5" />
                  <Text>{t("sourceBoard.actions.attach")}</Text>
                  <Icon name="arrow-down-s" class="size-3.5 opacity-70" />
                </Button>
              </TooltipView>
            }
          >
            {sessionId ? (
              <DropdownMenuItem testID={id("attach-current")} onSelect={attachToCurrentSession}>
                <Icon name="chat-4" class="size-4 shrink-0 text-muted-foreground" />
                <View class="min-w-0 flex-col">
                  <Text>{t("sourceBoard.actions.currentSession")}</Text>
                  {props.currentSessionTitle ? (
                    <Text class="truncate text-[12px] leading-[17px] text-muted-foreground">{props.currentSessionTitle}</Text>
                  ) : null}
                </View>
              </DropdownMenuItem>
            ) : null}
            {project ? (
              <>
                <DropdownMenuItem testID={id("attach-new-session")} onSelect={startSession}>
                  <Icon name="chat-new" class="size-4 shrink-0 text-muted-foreground" />
                  <Text>{t("sourceBoard.actions.newSession")}</Text>
                </DropdownMenuItem>
                {props.worktreeAvailable ? (
                  <DropdownMenuItem testID={id("attach-worktree")} onSelect={() => props.onStartWorktree(project, selectionOf(item))}>
                    <Icon name="worktree" class="size-4 shrink-0 text-muted-foreground" />
                    <Text>{t(pull ? "sourceBoard.actions.checkoutWorktree" : "sourceBoard.actions.newWorktreeSession")}</Text>
                  </DropdownMenuItem>
                ) : null}
                {props.worktreeAvailable && stackOnTop ? (
                  <DropdownMenuItem testID={id("attach-stack-on-top")} onSelect={stackOnTop}>
                    <Icon name="stack" class="size-4 shrink-0 text-muted-foreground" />
                    <Text>{stackOnTopLabel}</Text>
                  </DropdownMenuItem>
                ) : null}
              </>
            ) : null}
          </DropdownMenu>
        ) : null}
        {confirmation.dialog}
      </View>
    );
  };
}

const LINK_CLASS = cx(
  "shrink-0 flex-row items-center gap-1 rounded-md px-1.5 py-0.5 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] hover:bg-interactive-hover hover:text-foreground",
  REFERENCE_META_TEXT,
);

export type SourceBoardPullLinksProps = {
  pull: RepositoryChangeRequestReference;
  project: SourceBoardProject;
  repository: string | null;
  context: SourceControlReadContext;
  projectOwnsDirectory: (directory: string | undefined) => boolean;
  currentDirectory: string | undefined;
  onLeave?: () => void;
  revision?: string | null;
  writeAccess?: boolean;
  openPull?: (surface: "diff" | "walkthrough") => void;
  diffServing?: "served" | "not-served" | "unknown";
  mobile?: boolean;
  draftCount?: number;
  draftAuthor?: string | null;
  testID?: string;
};

export function SourceBoardPullLinks(props: SourceBoardPullLinksProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return () => {
    if (props.diffServing === "not-served") return null;
    return (
      <View testID={props.testID} class="flex-row items-center gap-1">
        <TooltipView
          testID={id("changes")}
          role="button"
          focusable
          onPress={() => props.openPull?.("diff")}
          tooltip={<TooltipContent sideOffset={6}>{t("contextTooltips.tracker.openChanges")}</TooltipContent>}
          class={LINK_CLASS}
        >
          <DiffViewIcon class="size-3.5" />
          <Text>{t("sourceBoard.actions.changes")}</Text>
          <Icon name="external-link" class="size-3.5" />
        </TooltipView>
        {props.mobile ? null : (
          <TooltipView
            testID={id("walkthrough")}
            role="button"
            focusable
            onPress={() => props.openPull?.("walkthrough")}
            tooltip={<TooltipContent sideOffset={6}>{t("contextTooltips.tracker.openWalkthrough")}</TooltipContent>}
            class={LINK_CLASS}
          >
            <Icon name="route" class="size-3.5 text-status-info" />
            <Text>{t("walkthrough.action.open")}</Text>
            <Icon name="external-link" class="size-3.5" />
          </TooltipView>
        )}
      </View>
    );
  };
}

export function SourceBoardReviewDraft(props: SourceBoardPullLinksProps) {
  return () => {
    const count = props.draftCount ?? 0;
    if (count === 0) return null;
    const label = count === 1 ? t("review.board.draft.one", { count }) : t("review.board.draft.other", { count });
    return (
      <View testID={props.testID} role="button" focusable onPress={() => props.openPull?.("diff")} class={LINK_CLASS}>
        <Text>{props.draftAuthor ? `${props.draftAuthor} · ${label}` : label}</Text>
      </View>
    );
  };
}
