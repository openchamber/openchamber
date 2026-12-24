import { Clipboard, computed, effect, Image, keymap, openUrl, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import type { ReferenceCommentActions, ReferenceThreadActions } from "@/components/references/ReferenceComments";
import type { CommentAttachments } from "@/components/references/ReferenceCommentsSection";
import type { CachedValue } from "@/components/references/referenceCache";
import type { ReferenceLinks } from "@/components/references/referenceLinks";
import { commentDraftScope } from "@/components/references/referenceCommentDrafts";
import { branchWriteAllowed, canEditReferenceText, canReplyToReference } from "@/components/references/referenceControls";
import {
  REFERENCE_META_TEXT,
  labelColor,
  newerTrackerRead,
  referenceNumberLabel,
  referencePickerItemKey,
  relativeTimeOf,
  repositoryStateLook,
} from "@/components/references/referencePickerItems";
import type { ReferencePickerItem } from "@/components/references/referencePickerItems";
import { buildReferenceTimeline, sortCommentsByTime } from "@/components/references/referenceTimeline";
import type { ReferenceCommentItem } from "@/components/references/referenceTimeline";
import { foldTrackerCollapsibles } from "@/components/references/trackerCollapsibles";
import type {
  CISummary,
  ChangeRequestListStatus,
  ChangeRequestRevision,
  ChangeRequestRevisionKind,
  PullRequestStackLayer,
  RepositoryReference,
  RepositoryReferenceComment,
  RepositoryReferenceDetail,
  TrackerItem,
  TrackerItemSummary,
} from "@/lib/api/types";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { joinProjectPath } from "@/lib/source-control/projectPath";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { unknownTrackerDescriptor } from "@/lib/trackers/descriptor";
import { isSettledTrackerState, trackerStateGlyph } from "@/lib/trackers/stateLook";
import type { TrackerDescriptor } from "@/lib/trackers/types";

import { t, template } from "../lib/i18n";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { CollapsedBody, ReferenceBody } from "./collapsed-body";
import { DiffCount } from "./diff-count/diff-count";
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { PreviewDisplayMenu } from "./preview-display-menu";
import { PreviewRefreshButton } from "./preview-refresh-button";
import { PullStackRows } from "./pull-stack-rows";
import { ReferenceBranchRow } from "./reference-branch-row";
import type { ReferenceBranchRowProps } from "./reference-branch-row";
import { ReferenceCommentsSection } from "./reference-comments-section";
import { ReferenceMarkdownEditor } from "./reference-markdown-editor";
import { LoadError, MetaRow, ReferenceAssigneesRow } from "./reference-meta-editors";
import { ChecksGlyph, DiscussionCategory, ReferenceLabelChips } from "./reference-picker-row";
import { ReferenceReviews } from "./reference-reviews";
import type { ReferenceReviewsProps } from "./reference-reviews";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";
import { Tooltip, TooltipContent, TooltipPressable } from "./tooltip";
import { RelatedTrackerItem, TrackerItemMeta } from "./tracker-item-meta";
import { useReferenceImagePreview } from "./use-reference-image-preview";

export type ReferencePreviewPurpose = "attach" | "worktree";

export type RevisionChoice = {
  revisions: ChangeRequestRevision[];
  selected: string | null;
  onSelect: (sha: string | null) => void;
};

export type ReferencePreviewDisplay = { newestFirst: boolean; collapseDescription: boolean };

export type RepositoryReadContext = { provider: string; instance: string; accountId: string } | "missing" | null;

type TextDraft = { title: string; body: string };

export type ReferencePreviewProps = {
  item: ReferencePickerItem | null;
  directory: string | null;
  pullStatus: CachedValue<ChangeRequestListStatus | null>;
  trackerDetail: CachedValue<TrackerItem>;
  repositoryDetail: CachedValue<RepositoryReferenceDetail>;
  purpose: ReferencePreviewPurpose;
  pinned: boolean;
  includeDiff: boolean;
  onIncludeDiffChange: (include: boolean) => void;
  now: number;
  footer?: JSX.Element;
  pullLinks?: JSX.Element;
  trackerStateControl?: JSX.Element;
  reply?: JSX.Element;
  labelsControl?: JSX.Element;
  reviewersControl?: JSX.Element;
  assigneesControl?: JSX.Element;
  onOpenChecks?: () => void;
  commentAttachments?: CommentAttachments;
  stateMenu?: JSX.Element;
  onOpenTrackerItem?: (item: TrackerItemSummary) => void;
  onRefresh?: () => Promise<void>;
  threadActions?: ReferenceThreadActions;
  reviewWrites?: Pick<ReferenceReviewsProps, "sourceControlProvider" | "sourceControlAuthEntry" | "changeRequestDismissReview" | "newMutationKey">;
  baseChange?: Pick<ReferenceBranchRowProps, "readContext" | "baseWrites">;
  commentActions?: ReferenceCommentActions;
  onOpenStackLayer?: (layer: PullRequestStackLayer) => void;
  revisionChoice?: RevisionChoice;
  onSaveText?: (input: { title: string; body: string }) => Promise<void>;
  sourceControlProvider?: (id: string) => SourceControlProviderDescriptor | undefined;
  trackerDescriptor?: (id: string) => TrackerDescriptor | undefined;
  display?: ReferencePreviewDisplay;
  onDisplayChange?: (display: ReferencePreviewDisplay) => void;
  repositoryReadContext?: RepositoryReadContext;
  rewriteMarkdown?: (markdown: string) => string;
  referenceLinks?: ReferenceLinks;
  textDraft?: TextDraft;
  onTextDraftChange?: (reference: RepositoryReference, draft: TextDraft | null) => void;
  testID?: string;
};

type StateLookIcon = string;

const DEFAULT_DISPLAY: ReferencePreviewDisplay = { newestFirst: false, collapseDescription: false };

const textDraftKey = (reference: { provider: string; url: string }) => JSON.stringify([getRuntimeKey(), reference.provider, reference.url]);

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

const tokenOf = (cssColor: string) => cssColor.match(/^var\(--(.+)\)$/)?.[1] ?? "muted-foreground";

const lookIcon = (icon: StateLookIcon) => {
  switch (icon) {
    case "record-circle":
      return <Icon name="record-circle" class="size-3.5" />;
    case "checkbox-circle":
      return <Icon name="checkbox-circle" class="size-3.5" />;
    case "close-circle":
      return <Icon name="close-circle" class="size-3.5" />;
    case "file-copy":
      return <Icon name="file-copy" class="size-3.5" />;
    case "git-merge":
      return <Icon name="git-merge" class="size-3.5" />;
    case "git-close-pull-request":
      return <Icon name="git-close-pull-request" class="size-3.5" />;
    case "git-pr-draft":
      return <Icon name="git-pr-draft" class="size-3.5" />;
    case "chat-check":
      return <Icon name="chat-check" class="size-3.5" />;
    case "discuss":
      return <Icon name="discuss" class="size-3.5" />;
    case "chat-off":
      return <Icon name="chat-off" class="size-3.5" />;
    case "checkbox-blank-circle":
      return <Icon name="checkbox-blank-circle" class="size-3.5" />;
    default:
      return <Icon name="git-pull-request" class="size-3.5" />;
  }
};

export function StatePill(props: { icon: StateLookIcon; color: string; label: string; trailing?: JSX.Element; testID?: string }) {
  const token = () => tokenOf(props.color);
  return (
    <View testID={props.testID} class={`h-6 shrink-0 flex-row items-center gap-1 rounded-full px-2 text-${token()} bg-${token()}/14`}>
      {lookIcon(props.icon)}
      <Text class={`text-[12.5px] leading-[18px] font-medium text-${token()}`}>{props.label}</Text>
      {props.trailing}
    </View>
  );
}

const relativeLabel = (iso: string | null | undefined, now: number) => {
  const relative = relativeTimeOf(iso, now);
  if (!relative) return null;
  return relative.key === "common.relative.justNow" ? t(relative.key) : t(relative.key, { count: relative.count });
};

const checksSummaryText = (checks: CISummary) => {
  if (checks.state === "failure") return t("references.picker.preview.checksFailed", { failed: checks.failure, total: checks.total });
  if (checks.state === "pending") return t("references.picker.preview.checksPending", { pending: checks.pending, total: checks.total });
  if (checks.state === "success") return t("references.picker.preview.checksPassed");
  return null;
};

export function ChecksSummaryLine(props: { checks: CISummary }) {
  return (
    <>
      <ChecksGlyph checks={props.checks} />
      {checksSummaryText(props.checks) ? <Text>{checksSummaryText(props.checks)}</Text> : null}
    </>
  );
}

const sendsLabel = (kind: RepositoryReference["kind"], purpose: ReferencePreviewPurpose) => {
  if (purpose === "worktree") {
    if (kind === "pull") return t("references.picker.preview.worktree.pull");
    if (kind === "discussion") return t("references.picker.preview.worktree.discussion");
    return t("references.picker.preview.worktree.issue");
  }
  if (kind === "pull") return t("references.picker.preview.sends.pull");
  if (kind === "discussion") return t("references.picker.preview.sends.discussion");
  return t("references.picker.preview.sends.issue");
};

const revisionKindLabel = (kind: ChangeRequestRevisionKind) => {
  switch (kind) {
    case "rework":
      return t("references.picker.preview.revision.kind.rework");
    case "trivial-rebase":
      return t("references.picker.preview.revision.kind.trivialRebase");
    case "merge-first-parent-update":
      return t("references.picker.preview.revision.kind.mergeUpdate");
    case "no-code-change":
      return t("references.picker.preview.revision.kind.noCodeChange");
    default:
      return t("references.picker.preview.revision.kind.noChange");
  }
};

const Pending = () => <Icon name="loader-4" class="size-3.5 animate-spin text-muted-foreground" />;

function RevisionPicker(props: { choice: RevisionChoice; testID?: string }) {
  const latest = () => props.choice.revisions.at(-1);
  const shown = () => props.choice.revisions.find((revision) => revision.sha === props.choice.selected) ?? latest();
  const labelOf = (revision: ChangeRequestRevision) =>
    revision === latest()
      ? t("references.picker.preview.revision.latest", { number: revision.number })
      : t("references.picker.preview.revision.number", { number: revision.number });
  return () => {
    const last = latest();
    const current = shown();
    if (!last || !current || props.choice.revisions.length < 2) return null;
    return (
      <DropdownMenu
        align="start"
        contentClass="w-64"
        trigger={
          <Tooltip sideOffset={6} content={<Text>{t("contextTooltips.tracker.choosePatchset")}</Text>}>
            <View
              testID={props.testID}
              role="button"
              accessibilityLabel={t("references.picker.preview.revision.label")}
              class="h-7 min-w-0 max-w-[14rem] flex-row items-center gap-1.5 rounded-[7px] bg-dropdown-trigger-bg px-2.5 hover:bg-dropdown-trigger-bg-hover"
            >
              <Text class="truncate text-[13.5px] leading-[20px] text-foreground">{labelOf(current)}</Text>
              <Icon name="arrow-down-s" class="size-3.5" />
            </View>
          </Tooltip>
        }
      >
        <DropdownMenuRadioGroup value={current.sha} onValueChange={(value: string) => props.choice.onSelect(value === last.sha ? null : value)}>
          {[...props.choice.revisions].reverse().map((revision) => (
            <DropdownMenuRadioItem
              value={revision.sha}
              label={revision.kind && revision.kind !== "rework" ? `${labelOf(revision)} · ${revisionKindLabel(revision.kind)}` : labelOf(revision)}
            />
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenu>
    );
  };
}

function ChangeFlags(props: { reference: RepositoryReference; testID?: string }) {
  return () => {
    const reference = props.reference;
    if (reference.kind !== "pull") return null;
    const flags = [
      reference.workInProgress && !reference.draft ? t("references.picker.preview.wip") : null,
      reference.private ? t("references.picker.preview.private") : null,
    ].filter((flag): flag is string => flag !== null);
    if (flags.length === 0 && !reference.topic) return null;
    return (
      <View testID={props.testID} class="min-w-0 flex-row flex-wrap items-center gap-1.5">
        {flags.map((flag) => (
          <View class="h-5 shrink-0 items-center justify-center rounded-full bg-surface-muted px-2">
            <Text class="text-[12px] leading-[17px] text-muted-foreground">{flag}</Text>
          </View>
        ))}
        {reference.topic ? (
          <Text class={`min-w-0 truncate text-[12.5px] leading-[18px] ${REFERENCE_META_TEXT}`}>
            {t("references.picker.preview.topic", { topic: reference.topic })}
          </Text>
        ) : null}
      </View>
    );
  };
}

const reviewVerdictLabel = (review: "approved" | "changes_requested" | "dismissed") =>
  review === "approved"
    ? t("references.picker.preview.review.approved")
    : review === "changes_requested"
      ? t("references.picker.preview.review.changesRequested")
      : t("references.picker.comment.dismissed");

const mapDetail = <T, R>(state: CachedValue<T>, map: (value: T) => R): CachedValue<R> =>
  state.status === "ready" ? { status: "ready", value: map(state.value) } : state;

const NO_CHECKS: CachedValue<CISummary | null> = { status: "ready", value: null };

const previewChecks = (
  reference: RepositoryReference,
  pullStatus: CachedValue<ChangeRequestListStatus | null>,
  detail: CachedValue<RepositoryReferenceDetail>,
): CachedValue<CISummary | null> => {
  if (reference.kind !== "pull" || reference.state !== "open") return NO_CHECKS;
  if (pullStatus.status === "ready" && pullStatus.value?.checks) return { status: "ready", value: pullStatus.value.checks };
  return mapDetail(detail, (value) => value.pull?.checks ?? null);
};

function PullDetailRows(props: {
  detail: CachedValue<RepositoryReferenceDetail>;
  reference: RepositoryReference;
  checks: CachedValue<CISummary | null>;
  links?: JSX.Element;
  onOpenChecks?: () => void;
  revisionChoice?: RevisionChoice;
  reviewersControl?: JSX.Element;
  reviewActions?: ReferenceThreadActions["reviews"];
  reviewWrites?: ReferencePreviewProps["reviewWrites"];
  testID?: string;
}) {
  return () => {
    const detail = props.detail;
    const pull = detail.status === "ready" ? detail.value.pull ?? null : null;
    const checks = props.checks;
    return (
      <>
        <MetaRow label={t("references.picker.preview.changes")}>
          <View testID={part(props.testID, "changes")} class="flex-row flex-wrap items-center gap-x-3 gap-y-1">
            {props.revisionChoice ? <RevisionPicker choice={props.revisionChoice} testID={part(props.testID, "revision")} /> : null}
            {detail.status === "error" ? (
              <LoadError error={detail.error} />
            ) : pull ? (
              <View class="flex-row items-center gap-2">
                <DiffCount added={pull.additions} removed={pull.deletions} />
                <View class="flex-row items-center gap-0.5">
                  <Icon name="file-list-2" class="size-3.5 text-muted-foreground" />
                  <Text class="text-muted-foreground">{String(pull.changedFiles)}</Text>
                </View>
              </View>
            ) : (
              <Pending />
            )}
            {props.links}
          </View>
        </MetaRow>
        {checks.status === "ready" ? (
          checks.value && checks.value.total > 0 ? (
            <MetaRow label={t("references.picker.preview.checks")}>
              {props.onOpenChecks ? (
                <Button
                  testID={part(props.testID, "checks")}
                  variant="ghost"
                  size="xs"
                  onPress={props.onOpenChecks}
                  tooltip={<TooltipContent sideOffset={6}><Text>{t("contextTooltips.tracker.showChecks")}</Text></TooltipContent>}
                  class="-ms-1.5 gap-1.5 self-start px-1.5 font-normal text-muted-foreground"
                >
                  <ChecksSummaryLine checks={checks.value} />
                  <Icon name="arrow-right-s" class="size-3.5 opacity-60" />
                </Button>
              ) : (
                <View testID={part(props.testID, "checks")} class="flex-row items-center gap-1.5 pb-[3px]">
                  <ChecksSummaryLine checks={checks.value} />
                </View>
              )}
            </MetaRow>
          ) : null
        ) : (
          <MetaRow label={t("references.picker.preview.checks")}>{checks.status === "error" ? <LoadError error={checks.error} /> : <Pending />}</MetaRow>
        )}
        {pull || props.reviewersControl ? (
          <ReferenceReviews {...props.reviewWrites} pull={pull} reference={props.reference} reviewersControl={props.reviewersControl} actions={props.reviewActions} />
        ) : null}
      </>
    );
  };
}

function CopyReferenceLinkButton(props: { url: string; class?: string; testID?: string }) {
  const copy = () => {
    void Clipboard.writeText(props.url).then((result) => {
      if (result !== "failed") toast.success(t("references.link.copied"));
      else toast.error(t("references.link.copyFailed"));
    });
  };
  return (
    <Tooltip side="bottom" sideOffset={6} content={<Text>{t("references.link.copy")}</Text>}>
      <TooltipPressable
        testID={props.testID}
        role="button"
        accessibilityLabel={t("references.link.copy")}
        onPress={copy}
        class={`size-6 shrink-0 items-center justify-center rounded-md hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${REFERENCE_META_TEXT} ${props.class ?? ""}`}
      >
        <Icon name="link" class="size-3.5" />
      </TooltipPressable>
    </Tooltip>
  );
}

function HostLink(props: { url: string; label: string; testID?: string }) {
  return (
    <Tooltip side="bottom" sideOffset={6} content={<Text>{t("contextTooltips.tracker.openOnHost", { host: props.label })}</Text>}>
      <TooltipPressable
        testID={props.testID}
        role="link"
        accessibilityLabel={props.label}
        onPress={() => void openUrl(props.url)}
        class={`shrink-0 flex-row items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-interactive-hover hover:text-foreground ${REFERENCE_META_TEXT}`}
      >
        <Text class={`text-[12.5px] leading-[18px] ${REFERENCE_META_TEXT}`}>{props.label}</Text>
        <Icon name="external-link" class="size-3.5" />
      </TooltipPressable>
    </Tooltip>
  );
}

function PreviewFrame(props: { pinned: boolean; header: JSX.Element; meta: JSX.Element; footer: JSX.Element; children: JSX.Element; testID?: string }) {
  const imagePreview = useReferenceImagePreview();
  if (!props.pinned) {
    return (
      <View testID={props.testID} class="flex-col gap-4">
        <View testID={part(props.testID, "header")} class="flex-col gap-2">
          {props.header}
        </View>
        <View testID={part(props.testID, "meta")} class="border-b border-edge pb-4">
          {props.meta}
        </View>
        {props.children}
        <View testID={part(props.testID, "footer")} class="rounded-lg border border-edge px-3 py-2.5">
          {props.footer}
        </View>
        {imagePreview.viewer}
      </View>
    );
  }
  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      <View class="shrink-0 border-b border-edge px-6 pb-4 pt-5">
        <View testID={part(props.testID, "header")} class="flex-col gap-2">
          {props.header}
        </View>
      </View>
      <ScrollableOverlay testID={part(props.testID, "scroll")} disableHorizontal outerClass="min-h-0 flex-1" contentClass="px-6 pb-5 pt-4">
        <View class="flex-col gap-4">
          <View testID={part(props.testID, "meta")} class="border-b border-edge pb-4">
            {props.meta}
          </View>
          {props.children}
        </View>
      </ScrollableOverlay>
      <View testID={part(props.testID, "footer")} class="shrink-0 border-t border-edge px-6 py-3">
        {props.footer}
      </View>
      {imagePreview.viewer}
    </View>
  );
}

type RepositoryPreviewProps = Omit<ReferencePreviewProps, "item" | "trackerDetail" | "repositoryDetail" | "trackerStateControl" | "onOpenTrackerItem" | "commentActions"> & {
  reference: RepositoryReference;
  detail: CachedValue<RepositoryReferenceDetail>;
  descriptor: SourceControlProviderDescriptor;
  commentActions?: ReferenceCommentActions & { draftScope: string };
};

function RepositoryPreview(props: RepositoryPreviewProps) {
  const localDisplay = signal(DEFAULT_DISPLAY);
  const display = () => props.display ?? localDisplay();
  const changeDisplay = (next: ReferencePreviewDisplay) => {
    localDisplay.set(next);
    props.onDisplayChange?.(next);
  };
  const brokenAvatar = signal<string | null>(null);
  const draftKey = () => textDraftKey(props.reference);
  const openEditor = signal<{ key: string; title: string; body: string } | null>(null);
  const savingKeys = signal<ReadonlySet<string>>(new Set());
  const savingSet = new Set<string>();
  const replyShownFor = signal<string | null>(null);
  let restoreEditFocus = false;

  const editing = () => {
    const open = openEditor();
    return open?.key === draftKey() ? open : null;
  };
  const saving = () => savingKeys().has(draftKey());
  const storedBody = () => (props.detail.status === "ready" ? props.detail.value.body : undefined) ?? props.reference.body;
  const canEditText = () => canEditReferenceText(props.reference, props.detail, props.descriptor.features, props.onSaveText !== undefined);
  const showEdit = () => canEditText() && editing() === null;
  const trimmedTitle = () => editing()?.title.trim() ?? "";
  const changed = () => {
    const current = editing();
    return current !== null && (trimmedTitle() !== props.reference.title || current.body !== storedBody());
  };
  const canSave = () => changed() && trimmedTitle().length > 0 && !saving();

  const editDraft = (next: TextDraft) => {
    props.onTextDraftChange?.(props.reference, next);
    openEditor.set({ key: draftKey(), ...next });
  };
  const markSaving = (key: string, on: boolean) => {
    if (on) savingSet.add(key);
    else savingSet.delete(key);
    savingKeys.set(new Set(savingSet));
  };
  const closeEditor = (key: string) => {
    if (openEditor()?.key !== key) return;
    restoreEditFocus = key === draftKey();
    openEditor.set(null);
  };
  const editButtonRef = (node: ViewRef) => {
    if (!restoreEditFocus) return;
    restoreEditFocus = false;
    node.focus();
  };
  const cancelEditing = () => {
    const key = draftKey();
    if (savingSet.has(key)) return;
    props.onTextDraftChange?.(props.reference, null);
    closeEditor(key);
  };
  const saveText = async () => {
    const current = editing();
    const save = props.onSaveText;
    const updateDraft = props.onTextDraftChange;
    const reference = props.reference;
    const key = draftKey();
    if (!current || !canSave() || !save || savingSet.has(key)) return;
    const input = { title: trimmedTitle(), body: current.body };
    markSaving(key, true);
    try {
      await save(input);
      updateDraft?.(reference, null);
      closeEditor(key);
    } catch (error) {
      toast.error(t("sourceBoard.edit.saveFailed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      markSaving(key, false);
    }
  };
  const openEditorFor = () => {
    const key = draftKey();
    openEditor.set({ key, ...(props.textDraft ?? { title: props.reference.title, body: storedBody() }) });
  };

  let unbindEditorKeys: (() => void) | undefined;
  const bindEditorKeys = (singleLine: boolean) => {
    unbindEditorKeys?.();
    const save = () => void saveText();
    unbindEditorKeys = keymap.bind(
      singleLine ? { escape: cancelEditing, "mod+enter": save, enter: save } : { escape: cancelEditing, "mod+enter": save },
      { when: "always", forFocus: true, overFocused: true },
    );
  };
  const unbindKeys = () => {
    unbindEditorKeys?.();
    unbindEditorKeys = undefined;
  };
  effect(() => () => unbindKeys());

  effect(() => {
    const allowed = canReplyToReference(props.reference, props.detail);
    const url = props.reference.url;
    const shown = replyShownFor();
    if (allowed && shown !== url) replyShownFor.set(url);
    if (!allowed && shown !== null && (shown !== url || props.detail.status !== "loading")) replyShownFor.set(null);
  });
  const canReply = () =>
    canReplyToReference(props.reference, props.detail) || (props.detail.status === "loading" && replyShownFor() === props.reference.url);

  const comments = () =>
    mapDetail(props.detail, (value) => {
      const commentItem = (comment: RepositoryReferenceComment, key: string): ReferenceCommentItem => {
        const location = comment.path ? `${comment.path}${comment.line ? `:${comment.line}` : ""}` : null;
        const item: ReferenceCommentItem = {
          kind: "comment",
          key,
          author: comment.author?.login ?? null,
          avatarUrl: comment.author?.avatarUrl ?? null,
          body: comment.body,
          createdAt: comment.createdAt,
          context: location ?? (comment.review && comment.review !== "commented" ? reviewVerdictLabel(comment.review) : null),
          location,
        };
        if (comment.id !== undefined) item.id = comment.id;
        if (comment.canUpdate !== undefined) item.canUpdate = comment.canUpdate;
        if (comment.canDelete !== undefined) item.canDelete = comment.canDelete;
        if (comment.answer) item.answer = comment.answer;
        if (comment.excerpt) item.excerpt = comment.excerpt;
        if (comment.thread) {
          item.thread = {
            ...comment.thread,
            replies: comment.thread.replies.map((reply, index) => ({ ...commentItem(reply, `${key}/${index}`), context: null })),
          };
        }
        return item;
      };
      return buildReferenceTimeline(
        value.comments.map((comment, index) => commentItem(comment, `${comment.url}#${index}`)),
        (value.pull?.commits ?? []).map((commit) => ({
          sha: commit.sha,
          headline: commit.headline,
          author: commit.author?.login ?? commit.authorName,
          avatarUrl: commit.author?.avatarUrl ?? null,
          committedAt: commit.committedAt,
          url: commit.url,
        })),
        value.references ?? [],
      );
    });

  const look = () => repositoryStateLook(props.reference, props.pullStatus.status === "ready" ? props.pullStatus.value : null);
  const labels = () => props.reference.labels.map((label) => ({ name: label.name, color: labelColor(label.color) }));
  const assignees = () => (props.reference.kind === "issue" && props.detail.status === "ready" ? props.detail.value.assignees : undefined);
  const showsAssignees = () =>
    props.reference.kind === "issue" &&
    (props.detail.status === "ready"
      ? assignees() !== undefined && (Boolean(props.assigneesControl) || (assignees()?.length ?? 0) > 0)
      : props.detail.status !== "error" && Boolean(props.assigneesControl));
  const updated = () => relativeLabel(props.reference.updatedAt, props.now);
  const body = () => (props.reference.body.trim() ? props.reference.body : "");
  const stack = () => (props.reference.kind === "pull" && props.detail.status === "ready" ? props.detail.value.pull?.stack ?? null : null);
  const numberLabel = (number: number) => referenceNumberLabel({ ...props.reference, number }, props.descriptor);
  const stackPosition = () => {
    const current = stack();
    return current ? current.layers.findIndex((layer) => layer.number === props.reference.number) + 1 : 0;
  };

  const footer = () =>
    props.footer ?? (
      <View class="flex-col gap-2">
        <Text testID={part(props.testID, "sends")} class="text-[12.5px] leading-[18px] text-muted-foreground">{sendsLabel(props.reference.kind, props.purpose)}</Text>
        {props.reference.kind === "pull" ? (
          <View class="flex-row items-center gap-2">
            <Checkbox
              testID={part(props.testID, "include-diff")}
              checked={props.includeDiff}
              onChange={props.onIncludeDiffChange}
              ariaLabel={t("references.picker.preview.includeDiff")}
            />
            <View focusable={false} onPress={() => props.onIncludeDiffChange(!props.includeDiff)}>
              <Text class="text-[12.5px] leading-[18px] text-foreground">{t("references.picker.preview.includeDiff")}</Text>
            </View>
          </View>
        ) : null}
      </View>
    );

  const header = (
    <>
      <View class="flex-row items-center gap-2">
        {props.stateMenu ? (
          <DropdownMenu
            align="start"
            contentClass="w-56"
            trigger={
              <Tooltip side="bottom" sideOffset={6} content={<Text>{t("contextTooltips.tracker.changeState")}</Text>}>
                <View
                  testID={part(props.testID, "state-menu")}
                  role="button"
                  accessibilityLabel={t("references.picker.preview.stateMenuAria", { state: template(look().labelKey) })}
                  class="shrink-0 rounded-full pb-px hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <StatePill
                    icon={look().icon}
                    color={look().color}
                    label={template(look().labelKey)}
                    trailing={<Icon name="arrow-down-s" class="size-3.5 opacity-70" />}
                  />
                </View>
              </Tooltip>
            }
          >
            {props.stateMenu}
          </DropdownMenu>
        ) : (
          <StatePill testID={part(props.testID, "state")} icon={look().icon} color={look().color} label={template(look().labelKey)} />
        )}
        <Text testID={part(props.testID, "number")} class={`truncate text-[12.5px] leading-[18px] ${REFERENCE_META_TEXT}`}>
          {`${joinProjectPath(props.reference.sourceRepo.owner, props.reference.sourceRepo.repo)} ${referenceNumberLabel(props.reference, props.descriptor)}`}
        </Text>
        {showEdit() ? (
          <Tooltip side="bottom" content={<Text>{t("sourceBoard.edit.action")}</Text>} triggerClass="ms-auto shrink-0">
            <TooltipPressable
              testID={part(props.testID, "edit")}
              ref={editButtonRef}
              role="button"
              accessibilityLabel={t("sourceBoard.edit.action")}
              onPress={openEditorFor}
              class={`size-6 shrink-0 items-center justify-center rounded-md hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${REFERENCE_META_TEXT}`}
            >
              <Icon name="pencil" class="size-3.5" />
            </TooltipPressable>
          </Tooltip>
        ) : null}
        {props.onRefresh ? <PreviewRefreshButton onRefresh={props.onRefresh} className={showEdit() ? undefined : "ms-auto"} /> : null}
        <CopyReferenceLinkButton testID={part(props.testID, "copy-link")} url={props.reference.url} class={props.onRefresh || showEdit() ? undefined : "ms-auto"} />
        <HostLink testID={part(props.testID, "host-link")} url={props.reference.url} label={props.descriptor.label} />
        <PreviewDisplayMenu referencePreviewNewestFirst={display().newestFirst} referencePreviewCollapseDescription={display().collapseDescription}
          onDisplayChange={(changes) => changeDisplay({
            newestFirst: changes.referencePreviewNewestFirst ?? display().newestFirst,
            collapseDescription: changes.referencePreviewCollapseDescription ?? display().collapseDescription,
          })} testID={part(props.testID, "display")} />
      </View>
      {editing() ? (
        <View testID={part(props.testID, "title-editor")} class="min-w-0 flex-1 flex-row items-center gap-2">
          <Input
            testID={part(props.testID, "title-input")}
            size="compact"
            autoFocus
            class="min-w-0 flex-1"
            value={editing()?.title ?? ""}
            onChange={(value) => {
              const current = editing();
              if (current) editDraft({ title: value, body: current.body });
            }}
            onFocus={() => bindEditorKeys(true)}
            onBlur={unbindKeys}
            label={t("sourceBoard.edit.title")}
            placeholder={t("sourceBoard.edit.title")}
            disabled={saving()}
          />
          <Button testID={part(props.testID, "save")} size="sm" onPress={() => void saveText()} disabled={!canSave()}>
            {saving() ? <Icon name="loader-4" class="size-3.5 animate-spin" /> : null}
            <Text>{t("sourceBoard.edit.save")}</Text>
          </Button>
          <Button testID={part(props.testID, "cancel")} size="sm" variant="ghost" onPress={cancelEditing} disabled={saving()} label={t("sourceBoard.edit.cancel")} />
        </View>
      ) : (
        <Text testID={part(props.testID, "title")} class="text-[14px] leading-5 font-semibold text-foreground">
          {props.reference.title}
        </Text>
      )}
      <ChangeFlags reference={props.reference} testID={part(props.testID, "flags")} />
    </>
  );

  const branchReferences = computed(() => {
    const reference = props.reference;
    return reference.kind === "pull" ? [reference] : [];
  });
  const branchRow = <Each of={branchReferences()} key={(reference) => reference.url}>{(reference) => (
    <ReferenceBranchRow
      reference={reference()}
      branchHeads={props.descriptor.features.branchHeads}
      descriptor={props.descriptor}
      directory={props.directory}
      readContext={props.baseChange?.readContext}
      baseWrites={props.baseChange?.baseWrites}
      branchWriteAccess={branchWriteAllowed(props.detail)}
      onChanged={props.onRefresh}
    />
  )}</Each>;
  const meta = (
    <View class="grid items-center gap-x-4 gap-y-1.5" style={{ gridTemplateColumns: "max-content minmax(0, 1fr)" }}>
      {props.reference.author ? (
        <MetaRow label={t("references.picker.preview.author")}>
          <View testID={part(props.testID, "author")} class="flex-row items-center gap-1.5">
            {props.reference.author.avatarUrl && props.reference.author.avatarUrl !== brokenAvatar() ? (
              <Image src={props.reference.author.avatarUrl} class="size-4 rounded-full" onError={() => brokenAvatar.set(props.reference.author?.avatarUrl ?? null)} />
            ) : props.reference.author.avatarUrl ? (
              <View class="size-4 items-center justify-center rounded-full bg-surface-muted">
                <Text class="text-[10px] leading-[10px]">{props.reference.author.login.slice(0, 1).toUpperCase()}</Text>
              </View>
            ) : null}
            <Text>{props.reference.author.login}</Text>
          </View>
        </MetaRow>
      ) : null}
      {updated() ? (
        <MetaRow label={t("references.picker.preview.updated")}>
          <Text>{updated()}</Text>
        </MetaRow>
      ) : null}
      {props.reference.kind === "discussion" ? (
        <>
          <MetaRow label={t("references.picker.preview.category")}>
            <DiscussionCategory category={props.reference.category} />
          </MetaRow>
          {props.reference.category.answerable ? (
            <MetaRow label={t("references.picker.preview.answer")}>
              {props.reference.answered ? (
                <View class="flex-row items-center gap-1">
                  <Icon name="checkbox-circle" class="size-3.5 text-status-success" />
                  <Text>{t("references.picker.state.answered")}</Text>
                </View>
              ) : (
                <Text>{t("references.picker.discussion.unanswered")}</Text>
              )}
            </MetaRow>
          ) : null}
          {props.reference.upvotes > 0 ? (
            <MetaRow label={t("references.picker.preview.upvotes")}>
              <Text class="tabular-nums">{String(props.reference.upvotes)}</Text>
            </MetaRow>
          ) : null}
          {props.reference.locked ? (
            <MetaRow label={t("references.picker.preview.locked")}>
              <Text>{t("references.picker.discussion.lockedNote")}</Text>
            </MetaRow>
          ) : null}
        </>
      ) : null}
      {branchRow}
      {props.reference.kind === "pull" ? (
        <>
          <PullDetailRows
            testID={props.testID}
            detail={props.detail}
            reference={props.reference}
            checks={previewChecks(props.reference, props.pullStatus, props.detail)}
            links={props.pullLinks}
            onOpenChecks={props.onOpenChecks}
            reviewersControl={props.reviewersControl}
            reviewActions={props.threadActions?.reviews}
            reviewWrites={props.reviewWrites}
            revisionChoice={props.descriptor.features.revisions ? props.revisionChoice : undefined}
          />
        </>
      ) : null}
      {showsAssignees() ? <ReferenceAssigneesRow control={props.assigneesControl} assignees={assignees() ?? []} /> : null}
      {props.labelsControl ? (
        <MetaRow label={t("references.picker.preview.labels")}>{props.labelsControl}</MetaRow>
      ) : labels().length > 0 ? (
        <MetaRow label={t("references.picker.preview.labels")}>
          <ReferenceLabelChips labels={labels()} />
        </MetaRow>
      ) : null}
    </View>
  );

  const stackSection = () => {
    const shownStack = stack();
    if (!shownStack) return null;
    return (
        <View testID={part(props.testID, "stack")} class="flex-col gap-2 border-b border-edge pb-4">
          <View class="flex-row items-center gap-2">
            <Text class="text-[13.5px] leading-[20px] font-semibold text-foreground">{t("stacks.preview.label")}</Text>
            {stackPosition() > 0 ? (
              <Text class={`text-[12.5px] leading-[18px] tabular-nums ${REFERENCE_META_TEXT}`}>
                {t("stacks.preview.position", { position: stackPosition(), size: shownStack.layers.length ?? 0 })}
              </Text>
            ) : null}
            {shownStack.number !== null && (shownStack.layers.filter((layer) => layer.state === "open").length ?? 0) > 1 ? (
              <View role="link" onPress={() => void openUrl(props.reference.url)} class={`ms-auto flex-row items-center gap-1 ${REFERENCE_META_TEXT}`}>
                <Text class={`text-[12.5px] leading-[18px] ${REFERENCE_META_TEXT}`}>{t("stacks.preview.rebaseOnHost")}</Text>
                <Icon name="external-link" class="size-3.5" />
              </View>
            ) : null}
          </View>
          <PullStackRows stack={shownStack} current={props.reference.number} numberLabel={numberLabel} currentLook={look()} onOpen={props.onOpenStackLayer} />
        </View>
    );
  };

  return (
    <PreviewFrame testID={props.testID} pinned={props.pinned} footer={footer()} header={header} meta={meta}>
      <>
        {stackSection()}

        <View testID={part(props.testID, "body")} class="min-w-0 flex-1">
          {editing() ? (
            <>
              <View onFocusIn={() => bindEditorKeys(false)} onFocusOut={unbindKeys}>
                <ReferenceMarkdownEditor
                  value={editing()?.body ?? ""}
                  onChange={(text: string) => {
                    const current = editing();
                    if (current) editDraft({ title: current.title, body: text });
                  }}
                  onSubmit={() => void saveText()}
                  onCancel={cancelEditing}
                  placeholder={t("sourceBoard.edit.body")}
                  disabled={saving()}
                  aria-label={t("sourceBoard.edit.body")}
                />
              </View>
            </>
          ) : body() ? (
            <CollapsedBody collapsed={display().collapseDescription}>
              <ReferenceBody content={body()} rewrite={props.rewriteMarkdown} repositoryLinks={props.referenceLinks?.repository ?? null} directory={props.referenceLinks?.directory ?? null} />
            </CollapsedBody>
          ) : (
            <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("references.picker.preview.noDescription")}</Text>
          )}
          {props.reference.bodyTruncated ? (
            <Text class="mt-3 text-[12.5px] leading-[18px] text-muted-foreground">{t("references.picker.preview.truncated")}</Text>
          ) : null}
        </View>

        <ReferenceCommentsSection
          state={comments()}
          total={props.detail.status === "ready" ? props.detail.value.commentTotal : null}
          activity={props.reference.kind === "pull"}
          now={props.now}
          attachments={props.commentAttachments}
          threadActions={props.threadActions}
          commentActions={props.commentActions}
          newestFirst={display().newestFirst}
          threadsUnavailable={props.detail.status === "ready" && props.detail.value.threadsUnavailable === true}
        />
        {canReply() ? props.reply : null}
      </>
    </PreviewFrame>
  );
}

function SubIssuesSection(props: { issue: TrackerItem; onOpen?: (issue: TrackerItemSummary) => void; testID?: string }) {
  return () => {
    const subIssues = props.issue.children ?? [];
    if (subIssues.length === 0) return null;
    const done = subIssues.filter((sub) => isSettledTrackerState(sub.state?.category)).length;
    return (
      <View testID={props.testID} class="flex-col gap-2 border-t border-edge pt-4">
        <View class="flex-row items-center gap-2">
          <Text class="text-[13.5px] leading-[20px] font-semibold text-foreground">{t("references.picker.preview.subIssues")}</Text>
          {props.issue.childrenMore ? null : (
            <Text class={`text-[12.5px] leading-[18px] tabular-nums ${REFERENCE_META_TEXT}`}>{`${done}/${subIssues.length}`}</Text>
          )}
        </View>
        <View class="flex-col gap-1.5">
          {subIssues.map((sub) => (
            <RelatedTrackerItem issue={sub} onOpen={props.onOpen} showAssignee />
          ))}
        </View>
        {props.issue.childrenMore ? (
          <View role="link" onPress={() => void openUrl(props.issue.url)} class={`self-start flex-row items-center gap-1 ${REFERENCE_META_TEXT}`}>
            <Text class={`text-[12.5px] leading-[18px] ${REFERENCE_META_TEXT}`}>{t("references.picker.preview.subIssuesMore", { count: subIssues.length })}</Text>
            <Icon name="external-link" class="size-3.5" />
          </View>
        ) : null}
      </View>
    );
  };
}

function TrackerPreview(props: {
  issue: TrackerItemSummary;
  detail: CachedValue<TrackerItem>;
  purpose: ReferencePreviewPurpose;
  pinned: boolean;
  now: number;
  footer?: JSX.Element;
  stateControl?: JSX.Element;
  reply?: JSX.Element;
  onOpenIssue?: (issue: TrackerItemSummary) => void;
  onRefresh?: () => Promise<void>;
  descriptor: (id: string) => TrackerDescriptor;
  display?: ReferencePreviewDisplay;
  onDisplayChange?: (display: ReferencePreviewDisplay) => void;
  testID?: string;
}) {
  const localDisplay = signal(DEFAULT_DISPLAY);
  const display = () => props.display ?? localDisplay();
  const changeDisplay = (next: ReferencePreviewDisplay) => {
    localDisplay.set(next);
    props.onDisplayChange?.(next);
  };
  const full = () => (props.detail.status === "ready" && props.detail.value.id === props.issue.id ? props.detail.value : null);
  const issue = () => newerTrackerRead(props.issue, full());
  const descriptor = () => props.descriptor(issue().provider);
  const capabilities = () => descriptor().capabilities;
  const look = () => trackerStateGlyph(issue().state?.category);
  const labels = () =>
    capabilities().labels
      ? (issue().labels ?? full()?.labels ?? props.issue.labels ?? []).map((label) => ({ name: label.name, color: labelColor(label.color) }))
      : [];
  const parent = () => (capabilities().children ? issue().parent ?? full()?.parent ?? props.issue.parent ?? null : null);
  const comments = () =>
    mapDetail(props.detail, (value) => {
      const items = (value.comments ?? []).map(
        (comment): ReferenceCommentItem => ({
          kind: "comment",
          key: comment.id,
          author: comment.author?.name ?? null,
          avatarUrl: comment.author?.avatarUrl ?? null,
          body: foldTrackerCollapsibles(comment.body),
          createdAt: comment.createdAt,
          context: null,
          location: null,
        }),
      );
      return display().newestFirst ? sortCommentsByTime(items, true) : items;
    });

  const footer = () =>
    props.footer ?? (
      <Text class="text-[12.5px] leading-[18px] text-muted-foreground">
        {props.purpose === "worktree" ? t("references.picker.preview.worktree.issue") : t("references.picker.preview.sends.tracker")}
      </Text>
    );

  const header = (
    <>
      <View class="flex-row items-center gap-2">
        {props.stateControl ??
          (issue().state?.name ? <StatePill testID={part(props.testID, "state")} icon={look().icon} color={look().color} label={issue().state?.name ?? ""} /> : null)}
        <Text testID={part(props.testID, "number")} class={`truncate text-[12.5px] leading-[18px] ${REFERENCE_META_TEXT}`}>
          {issue().identifier}
        </Text>
        {props.onRefresh ? <PreviewRefreshButton onRefresh={props.onRefresh} className="ms-auto" /> : null}
        <CopyReferenceLinkButton testID={part(props.testID, "copy-link")} url={issue().url} class={props.onRefresh ? undefined : "ms-auto"} />
        <HostLink testID={part(props.testID, "host-link")} url={issue().url} label={descriptor().name} />
        <PreviewDisplayMenu referencePreviewNewestFirst={display().newestFirst} referencePreviewCollapseDescription={display().collapseDescription}
          onDisplayChange={(changes) => changeDisplay({
            newestFirst: changes.referencePreviewNewestFirst ?? display().newestFirst,
            collapseDescription: changes.referencePreviewCollapseDescription ?? display().collapseDescription,
          })} testID={part(props.testID, "display")} />
      </View>
      <Text testID={part(props.testID, "title")} class="text-[14px] leading-5 font-semibold text-foreground">
        {issue().title}
      </Text>
    </>
  );

  return (
    <PreviewFrame
      testID={props.testID}
      pinned={props.pinned}
      footer={footer()}
      header={header}
      meta={
        <TrackerItemMeta
          issue={issue()}
          parent={parent()}
          assignee={issue().assignee?.name}
          updated={relativeLabel(issue().updatedAt, props.now)}
          labels={labels()}
          capabilities={capabilities()}
          onOpenIssue={props.onOpenIssue}
        />
      }
    >
      <>
        <View testID={part(props.testID, "body")} class="min-w-0 flex-1">
          {props.detail.status === "loading" || props.detail.status === "idle" ? (
            <View class="flex-row items-center gap-2 pb-1 pt-0.5">
              <Icon name="loader-4" class="size-3.5 animate-spin text-muted-foreground" />
              <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("references.picker.loading")}</Text>
            </View>
          ) : props.detail.status === "error" ? (
            <Text class="text-[12.5px] leading-[18px] text-status-error-text">{t("references.picker.error.load", { error: props.detail.error })}</Text>
          ) : full()?.description?.trim() ? (
            <CollapsedBody collapsed={display().collapseDescription}>
              <ReferenceBody content={foldTrackerCollapsibles(full()?.description ?? "")} />
            </CollapsedBody>
          ) : (
            <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("references.picker.preview.noDescription")}</Text>
          )}
        </View>
        {(() => {
          const loaded = full();
          return loaded && capabilities().children ? (
            <SubIssuesSection testID={part(props.testID, "sub-issues")} issue={loaded} onOpen={props.onOpenIssue} />
          ) : null;
        })()}
        {props.detail.status === "ready" ? <ReferenceCommentsSection state={comments()} total={null} now={props.now} /> : null}
        {capabilities().comments ? props.reply : null}
      </>
    </PreviewFrame>
  );
}

export function ReferencePreview(props: ReferencePreviewProps) {
  const providerOf = (id: string) => props.sourceControlProvider?.(id) ?? unknownProviderDescriptor(id);
  const trackerOf = (id: string) => props.trackerDescriptor?.(id) ?? unknownTrackerDescriptor(id);
  const commentAccount = () => {
    const context = props.repositoryReadContext ?? null;
    return context && context !== "missing" ? [context.provider, context.instance, context.accountId].join("\u0000") : "";
  };

  const repositories = computed(() => {
    const item = props.item;
    return item?.source === "repository" ? [item] : [];
  });
  const other = () => {
    const item = props.item;
    if (!item) {
      return (
        <View testID={props.testID} class="h-full items-center justify-center px-6">
          <Text class="text-center text-[12.5px] leading-[18px] text-muted-foreground">{t("references.picker.preview.empty")}</Text>
        </View>
      );
    }
    if (item.source === "tracker") {
      return (
        <TrackerPreview
          testID={props.testID}
          issue={item.item}
          detail={props.trackerDetail}
          purpose={props.purpose}
          pinned={props.pinned}
          now={props.now}
          footer={props.footer}
          stateControl={props.trackerStateControl}
          reply={props.reply}
          onOpenIssue={props.onOpenTrackerItem}
          onRefresh={props.onRefresh}
          descriptor={trackerOf}
          display={props.display}
          onDisplayChange={props.onDisplayChange}
        />
      );
    }
    return null;
  };
  return (
    <>
      {other}
      <Each of={repositories()} key={referencePickerItemKey}>{(item) => {
        const descriptor = computed(() => providerOf(item().reference.provider));
        return (
      <RepositoryPreview
        reference={item().reference}
        directory={props.directory} pullStatus={props.pullStatus} purpose={props.purpose} pinned={props.pinned}
        includeDiff={props.includeDiff} onIncludeDiffChange={props.onIncludeDiffChange} now={props.now}
        footer={props.footer} pullLinks={props.pullLinks} reply={props.reply}
        labelsControl={props.labelsControl} reviewersControl={props.reviewersControl} assigneesControl={props.assigneesControl}
        onOpenChecks={props.onOpenChecks} commentAttachments={props.commentAttachments} stateMenu={props.stateMenu}
        onRefresh={props.onRefresh} threadActions={props.threadActions} reviewWrites={props.reviewWrites} baseChange={props.baseChange}
        onOpenStackLayer={props.onOpenStackLayer} revisionChoice={props.revisionChoice} onSaveText={props.onSaveText}
        sourceControlProvider={props.sourceControlProvider} trackerDescriptor={props.trackerDescriptor}
        display={props.display} onDisplayChange={props.onDisplayChange} repositoryReadContext={props.repositoryReadContext}
        rewriteMarkdown={props.rewriteMarkdown} referenceLinks={props.referenceLinks}
        textDraft={props.textDraft} onTextDraftChange={props.onTextDraftChange} testID={props.testID}
        detail={props.repositoryDetail}
        descriptor={descriptor()}
        commentActions={
          descriptor().features.commentEdit && props.commentActions
            ? { ...props.commentActions, draftScope: commentDraftScope(getRuntimeKey(), props.directory, commentAccount(), item().reference.url) }
            : undefined
        }
      />
        );
      }}</Each>
    </>
  );
}
