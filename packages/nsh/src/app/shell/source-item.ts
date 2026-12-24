import * as React from "react";

import { usePendingComposerReferences } from "@/components/chat/composer/pendingComposerReferences";
import type { ComposerReferenceHandoff } from "@/components/chat/composer/pendingComposerReferences";
import { forgetLabelWrite } from "@/components/references/labelWrites";
import { useProjectUploadRewrite } from "@/components/references/projectUploads";
import type { CachedValue } from "@/components/references/referenceCache";
import { branchWriteAllowed } from "@/components/references/referenceControls";
import { useOpenChatLink } from "@/components/chat/useOpenChatLink";
import { useReferenceLinks } from "@/components/references/referenceLinks";
import { canChangeReferenceState } from "@/components/references/referencePickerItems";
import type { ReferencePickerItem, ReferencePickerSelection } from "@/components/references/referencePickerItems";
import { forgetRepositoryPullStatus, readTrackerItemDetail } from "@/components/references/referenceSources";
import type { useRepositoryReadContext } from "@/components/references/referenceSources";
import {
  forgetReferenceTextDraft, referenceTextDraft, referenceTextDraftKey, rememberReferenceTextDraft,
} from "@/components/references/referenceTextDrafts";
import { resolveComposerReferences } from "@/components/references/resolveComposerReferences";
import { rememberTrackerReplyDraft, trackerReplyDraft } from "@/components/references/trackerReplyDrafts";
import { readyValue } from "@/components/references/useReferenceBrowser";
import { rememberReviewWriteAccess } from "@/components/review/useChangeRequestReview";
import { resolvePullLinkTarget } from "@/components/sourceBoard/boardRepository";
import { claimChangeRequestWrite, releaseChangeRequestWrite, useChangeRequestWrite } from "@/components/sourceBoard/changeRequestWrites";
import { newMutationKey } from "@/components/sourceBoard/mutationKey";
import { usePullAttachments } from "@/components/sourceBoard/pullAttachments";
import { useThreadActions } from "@/components/sourceBoard/threadActions";
import { deleteRepositoryComment, updateRepositoryComment } from "@/components/sourceBoard/updateItemComment";
import { updateRepositoryItemText } from "@/components/sourceBoard/updateItemText";
import { readMergeMethod, rememberMergeMethod } from "@/components/views/git/mergeMethodPreference";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import type { ChangeRequestListStatus, RepositoryReferenceDetail, RuntimeAPIs, SourceControlReadContext, TrackerItem } from "@/lib/api/types";
import type { PullRequestSource } from "@/lib/diff/pullRequestDiff";
import { useI18n } from "@/lib/i18n";
import { readSourceControlProvider, useChangeRequestDiffServing, useSourceControlProvider } from "@/lib/source-control/providers/registry";
import type { SourceControlCapabilities } from "@/lib/source-control/types";
import { formatShortcutForDisplay } from "@/lib/shortcuts";
import type { TrackedThread } from "@/lib/trackedItems/model";
import { readTrackerDescriptor, useTrackerDescriptor } from "@/lib/trackers/registry";
import { openExternalUrl } from "@/lib/url";
import { getChangeRequestContextKey, useChangeRequestContextStore } from "@/stores/useChangeRequestContextStore";
import { usePullRequestSelectionStore } from "@/stores/usePullRequestSelectionStore";
import {
  selectReferencePreviewDisplay, useReferencePreviewDisplayStore, writeReferencePreviewDisplay,
} from "@/stores/useReferencePreviewDisplayStore";
import { useSourceControlAuthEntry } from "@/stores/useSourceControlAuthStore";
import { useTrackedRecords } from "@/stores/useTrackedItemsStore";
import { trackerAccountIdOn, useTrackerAuthEntry } from "@/stores/useTrackerAuthStore";
import { useUIStore } from "@/stores/useUIStore";
import { useWalkthroughStore } from "@/stores/useWalkthroughStore";
import { useSessionSelector } from "@/sync/sync-context";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { SourceBoardPullLinksProps, SourceBoardRuntime } from "../../ui/source-board-actions";
import type { SourceBoardChecksDialogProps } from "../../ui/source-board-checks-dialog";
import type { BoardPreviewSource } from "../../ui/source-board-view";
import { toast } from "../../ui/toast";

type Preview = BoardPreviewSource["preview"];
type Controls = NonNullable<BoardPreviewSource["controls"]>;

const TRACKER_DRAFTS = { read: trackerReplyDraft, write: rememberTrackerReplyDraft };
const sessionTitle = (session: { title: string } | undefined) => session?.title ?? null;
const writeTextDraft: Preview["onTextDraftChange"] = (reference, draft) => {
  const key = referenceTextDraftKey(reference);
  if (draft) rememberReferenceTextDraft(key, draft);
  else forgetReferenceTextDraft(key);
};
const notify: SourceBoardRuntime["notify"] = {
  success: (title) => toast.success(title),
  message: (title, description) => toast.message(title, { description }),
  error: (title, description) => toast.error(title, { description }),
};

export async function attachBoardReference(
  { sourceControl, trackers }: Pick<RuntimeAPIs, "sourceControl" | "trackers">,
  selection: ReferencePickerSelection,
  context: SourceControlReadContext | null,
  target: ComposerReferenceHandoff,
) {
  const { references, failures } = await resolveComposerReferences([selection], {
    sourceControl,
    context,
    readTrackerDetail: (provider, itemId, instance) => trackers
      ? readTrackerItemDetail(trackers, provider, itemId, instance)
      : Promise.reject(new Error("Trackers are not available here")),
    trackerName: (provider) => readTrackerDescriptor(provider).name,
  });
  if (references.length > 0) usePendingComposerReferences.getState().push(references, target);
  return failures[0];
}

function useCapabilities(context: SourceControlReadContext | null, sourceControl: RuntimeAPIs["sourceControl"]) {
  const [state, setState] = React.useState<{ context: SourceControlReadContext; capabilities: SourceControlCapabilities } | null>(null);
  React.useEffect(() => {
    if (!context) return;
    let cancelled = false;
    void sourceControl.capabilities(context)
      .then((capabilities) => { if (!cancelled) setState({ context, capabilities }); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [context, sourceControl]);
  return state && state.context === context ? state.capabilities : null;
}

export function openPullLink(props: SourceBoardPullLinksProps, surface: "diff" | "walkthrough", openMobileChanges?: () => void) {
  const { pull, project, repository, context, projectOwnsDirectory, currentDirectory, revision, writeAccess } = props;
  rememberReviewWriteAccess(context, { owner: pull.sourceRepo.owner, name: pull.sourceRepo.repo }, pull.number, writeAccess);
  const source: PullRequestSource = {
    kind: "pr", number: pull.number, sourceRepo: { owner: pull.sourceRepo.owner, repo: pull.sourceRepo.repo },
    linked: context.linked,
  };
  if (revision) source.revision = revision;
  const target = resolvePullLinkTarget({
    projectPath: project.path,
    repository,
    currentDirectory: currentDirectory ?? null,
    owned: Boolean(currentDirectory && projectOwnsDirectory(currentDirectory)),
  });
  const ui = useUIStore.getState();
  if (openMobileChanges) {
    if (target.mobileDirectory === currentDirectory) ui.closeMainSurfaces();
    else useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: project.path });
    usePullRequestSelectionStore.getState().requestDiff(target.mobileRequestDirectory, source, target.mobileRepository);
    openMobileChanges();
    return;
  }
  const { panelDirectory, targetDirectory, requestDirectory } = target;
  if (currentDirectory) ui.closeMainSurfaces();
  else useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: project.path });
  if (surface === "diff") {
    usePullRequestSelectionStore.getState().requestDiff(requestDirectory, source);
    ui.openContextPanelTab(panelDirectory, { mode: "diff", diffScope: "pr", targetDirectory });
  } else {
    useWalkthroughStore.getState().requestTarget(requestDirectory, { source, context });
    ui.openContextPanelTab(panelDirectory, { mode: "walkthrough", targetDirectory });
  }
}

export type SourceItemInput = {
  item: ReferencePickerItem | null;
  directory: string | null;
  actionContext: ReturnType<typeof useRepositoryReadContext>;
  project: SourceBoardPullLinksProps["project"] | null;
  detail: CachedValue<RepositoryReferenceDetail>;
  trackerDetail: CachedValue<TrackerItem>;
  trackerItem: TrackerItem | null;
  pullStatus: CachedValue<ChangeRequestListStatus | null>;
  revision?: string | null;
  worktreeAvailable: boolean;
  links?: Pick<SourceBoardPullLinksProps, "project" | "repository" | "projectOwnsDirectory" | "currentDirectory" | "mobile">;
  openMobileChanges?: () => void;
  openLink?: (url: string) => void;
  uploads?: boolean;
  refresh: () => Promise<void>;
  refreshTracker: () => Promise<void>;
  onTrackerChanged: () => void;
  onLabelsWritten?: NonNullable<Controls["labels"]>["onWritten"];
  celebrate: (volleys: number) => void;
};

export function useSourceItem({
  item, directory, actionContext, project, detail, trackerDetail, trackerItem, pullStatus, revision = null, worktreeAvailable, links, openMobileChanges, openLink, uploads = true,
  refresh, refreshTracker, onTrackerChanged, onLabelsWritten, celebrate,
}: SourceItemInput) {
  const { t } = useI18n();
  const { sourceControl, trackers } = useRuntimeAPIs();
  const repositoryReference = item?.source === "repository" ? item.reference : null;
  const linked = repositoryReference?.linked === true;
  const boundContext = actionContext && actionContext !== "missing" ? actionContext : null;
  const readContext = React.useMemo(() => (boundContext && linked ? { ...boundContext, linked: true as const } : boundContext), [boundContext, linked]);
  const context = linked ? null : boundContext;
  const previewDescriptor = useSourceControlProvider(repositoryReference?.provider);
  const trackerStatusDescriptor = useTrackerDescriptor(trackerItem?.provider);
  const trackerReplyItem = item?.source === "tracker" ? trackerItem ?? item.item : null;
  const replyDescriptor = useTrackerDescriptor(trackerReplyItem?.provider);
  const trackerReplyAccount = trackerAccountIdOn(useTrackerAuthEntry(trackerReplyItem?.provider), trackerReplyItem?.instance);
  const rewriteMarkdown = useProjectUploadRewrite(directory, uploads ? repositoryReference : null);
  const referenceLinks = useReferenceLinks(directory, repositoryReference);
  const openChatLink = useOpenChatLink(directory ?? "");
  const newestFirst = useReferencePreviewDisplayStore((state) => selectReferencePreviewDisplay(state).referencePreviewNewestFirst);
  const collapseDescription = useReferencePreviewDisplayStore((state) => selectReferencePreviewDisplay(state).referencePreviewCollapseDescription);
  const previewPull = repositoryReference?.kind === "pull" ? repositoryReference : null;
  const openPull = previewPull?.state === "open" ? previewPull : null;
  const writeAccess = readyValue(detail)?.writeAccess;
  const busy = useChangeRequestWrite(previewPull);
  const trackedPulls = React.useMemo<TrackedThread<"pull">[]>(() => openPull && context ? [{
    provider: context.provider, instance: context.instance, accountId: context.accountId,
    kind: "pull", owner: openPull.sourceRepo.owner, repo: openPull.sourceRepo.repo, number: openPull.number,
  }] : [], [context, openPull]);
  const [liveRecord] = useTrackedRecords(trackedPulls);
  const capabilities = useCapabilities(openPull && uploads ? context : null, sourceControl);
  const currentSessionId = useSessionUIStore((state) => (state.newSessionDraft?.open ? null : state.currentSessionId));
  const currentSessionDirectory = currentSessionId ? useSessionUIStore.getState().getDirectoryForSession(currentSessionId) ?? undefined : undefined;
  const currentSessionTitle = useSessionSelector(currentSessionId, currentSessionDirectory, sessionTitle);
  const runtime: SourceBoardRuntime = {
    sourceControl, descriptor: readSourceControlProvider, notify, newMutationKey, forgetLabelWrite,
    claimWrite: claimChangeRequestWrite, releaseWrite: releaseChangeRequestWrite, readMergeMethod, rememberMergeMethod, celebrate,
    attachToComposer: (selection, target) => {
      void attachBoardReference({ sourceControl, trackers }, selection, readContext, target).then((failure) => {
        if (failure) toast.error(t("sourceBoard.error.attachFailed", { item: failure.label }), { description: failure.error });
      });
    },
  };
  const attachments = usePullAttachments(repositoryReference);
  const checksKey = previewPull && readContext ? getChangeRequestContextKey(readContext, previewPull.number, {
    owner: previewPull.sourceRepo.owner, name: previewPull.sourceRepo.repo,
  }) : null;
  const checksEntry = useChangeRequestContextStore((state) => checksKey ? state.entries[checksKey] : undefined);
  const ensureChecks = React.useCallback<NonNullable<SourceBoardChecksDialogProps["ensure"]>>(
    async (target, number, request) => { await useChangeRequestContextStore.getState().ensure(sourceControl, target, number, request); },
    [sourceControl],
  );
  const diffServing = useChangeRequestDiffServing(readContext?.provider);
  const pullLinks = links && previewPull && readContext ? { ...links, pull: previewPull, context: readContext, writeAccess } : undefined;

  const writableReference = repositoryReference && context ? { context, reference: repositoryReference } : null;
  const saveText: Preview["onSaveText"] = writableReference ? async (input) => {
    await updateRepositoryItemText(sourceControl, writableReference.context, writableReference.reference, input);
    await refresh();
  } : undefined;
  const threadActions = useThreadActions(repositoryReference, context, refresh);
  const reviewAuthEntry = useSourceControlAuthEntry(threadActions?.reviews?.context ?? { provider: repositoryReference?.provider ?? "", instance: "" });
  const commentActions: Preview["commentActions"] = writableReference ? {
    update: async (comment, body) => {
      if (!comment.id) return;
      await updateRepositoryComment(sourceControl, writableReference.context, writableReference.reference, { id: comment.id }, body);
      await refresh();
    },
    remove: async (comment) => {
      if (!comment.id) return;
      await deleteRepositoryComment(sourceControl, writableReference.context, writableReference.reference, { id: comment.id });
      await refresh();
    },
  } : undefined;
  const refreshFromHost = async () => {
    if (context && repositoryReference) {
      const { sourceRepo, number } = repositoryReference;
      const target = { owner: sourceRepo.owner, repo: sourceRepo.repo, number };
      await sourceControl.refreshProviderReads(context, { item: target }).catch(() => undefined);
      forgetRepositoryPullStatus(target);
    }
    await refresh();
  };
  const editorAPI = { sourceControl, descriptor: previewDescriptor, newMutationKey };
  const controls: Controls = {
    actions: item ? {
      item,
      project,
      context: readContext,
      onChanged: refresh,
      branchWriteAccess: branchWriteAllowed(detail),
      worktreeAvailable: worktreeAvailable && !linked,
      stack: repositoryReference && detail.status === "ready" ? detail.value.pull?.stack ?? null : null,
      mergeable: previewPull ? readyValue(pullStatus)?.mergeable ?? null : null,
      runtime, busy: openPull ? busy : null, liveMerge: liveRecord?.type === "pull" ? liveRecord.state : null, capabilities, currentSessionTitle,
    } : undefined,
    checks: previewPull && readContext ? {
      pull: previewPull, context: readContext, onAttachFailed: attachments.attachFailedChecks,
      descriptor: previewDescriptor,
      entry: checksEntry ? { ...checksEntry, result: checksEntry.result ? { ci: checksEntry.result.ci ?? null } : null } : undefined,
      ensure: ensureChecks,
    } : undefined,
    trackerStatus: trackerItem ? {
      item: trackerItem, tracker: trackers, stateUpdate: trackerStatusDescriptor.capabilities.stateUpdate,
      onChanged: onTrackerChanged,
    } : undefined,
    stateMenu: item?.source === "repository" && context && canChangeReferenceState(item.reference, detail)
      ? { item, context, writeAccess, onChanged: refresh, runtime, capabilities } : undefined,
    labels: repositoryReference && context
      ? { ...editorAPI, reference: repositoryReference, context, onWritten: onLabelsWritten, onChanged: refresh } : undefined,
    assignees: repositoryReference?.kind === "issue" && context
      ? { ...editorAPI, issue: repositoryReference, detail: detail, writeAccess, context, onChanged: refresh } : undefined,
    reviewers: previewPull && context
      ? { ...editorAPI, pull: previewPull, detail: detail, context, onChanged: refresh } : undefined,
    trackerReply: trackerReplyItem ? {
      item: trackerReplyItem, descriptor: replyDescriptor, onRefresh: refreshTracker,
      account: trackerReplyAccount, drafts: TRACKER_DRAFTS, commentCreate: trackers?.commentCreate,
    } : undefined,
    reply: repositoryReference && context ? {
      ...editorAPI, reference: repositoryReference, context, onRefresh: refresh, commentShortcut: formatShortcutForDisplay("mod+enter"),
    } : undefined,
    pullLinks: pullLinks ? {
      ...pullLinks, revision, diffServing,
      openPull: (surface) => openPullLink({ ...pullLinks, revision }, surface, openMobileChanges),
    } : undefined,
  };
  const itemPreview: Omit<Preview, "now"> = {
    item,
    directory,
    pullStatus,
    trackerDetail: trackerDetail,
    repositoryDetail: detail,
    onRefresh: item?.source === "tracker" ? refreshTracker : repositoryReference && readContext ? refreshFromHost : undefined,
    onSaveText: saveText,
    threadActions,
    reviewWrites: {
      sourceControlProvider: previewDescriptor,
      sourceControlAuthEntry: reviewAuthEntry,
      changeRequestDismissReview: sourceControl.changeRequestDismissReview,
      newMutationKey,
    },
    baseChange: previewPull ? {
      readContext: actionContext,
      baseWrites: {
        sourceControl, write: busy, claimWrite: claimChangeRequestWrite, releaseWrite: releaseChangeRequestWrite, newMutationKey,
      },
    } : undefined,
    commentActions,
    commentAttachments: repositoryReference ? { onAttach: attachments.attachComment, onAttachAll: attachments.attachComments } : undefined,
    sourceControlProvider: readSourceControlProvider,
    trackerDescriptor: readTrackerDescriptor,
    repositoryReadContext: repositoryReference ? actionContext : null,
    referenceLinks,
    onOpenLink: (url, modifiers) => {
      if (url.startsWith("#")) return;
      const modified = modifiers && (modifiers.platform || modifiers.control || modifiers.shift || modifiers.alt);
      if (modified || !/^https?:/i.test(url)) void openExternalUrl(url);
      else (openLink ?? openChatLink)(url);
    },
    rewriteMarkdown: rewriteMarkdown ?? undefined,
    display: { newestFirst, collapseDescription },
    onDisplayChange: (display) => writeReferencePreviewDisplay({
      referencePreviewNewestFirst: display.newestFirst,
      referencePreviewCollapseDescription: display.collapseDescription,
    }),
    textDraft: repositoryReference ? referenceTextDraft(referenceTextDraftKey(repositoryReference)) : undefined,
    onTextDraftChange: writeTextDraft,
  };
  return {
    controls, preview: itemPreview,
    previewDescriptor, readContext, context, previewPull, openPull, writeAccess,
  };
}
