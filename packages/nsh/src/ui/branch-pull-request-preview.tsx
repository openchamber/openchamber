import { signal, untracked } from "nsh";
import type { JSX } from "nsh";

import { branchWriteAllowed } from "@/components/references/referenceControls";
import { canChangeReferenceState } from "@/components/references/referencePickerItems";
import type { CachedValue } from "@/components/references/referenceCache";
import type { PullRequestStack, RepositoryChangeRequestReference, RepositoryReferenceDetail, SourceControlReadContext } from "@/lib/api/types";
import type { ChangeRequest } from "@/lib/source-control/types";

import { NewWorktreeDialog } from "./new-worktree-dialog";
import { ReferencePreview } from "./reference-preview";
import type { ReferencePreviewProps } from "./reference-preview";
import { SourceBoardActions, SourceBoardPullLinks, SourceBoardStateMenuItems } from "./source-board-actions";
import type { SourceBoardActionsProps, SourceBoardPullLinksProps } from "./source-board-actions";
import { SourceBoardChecksDialog } from "./source-board-checks-dialog";
import type { SourceBoardChecksDialogProps } from "./source-board-checks-dialog";
import { SourceBoardLabels, SourceBoardReviewerPicker } from "./source-board-meta-editors";
import type { SourceBoardLabelsProps, SourceBoardReviewerPickerProps } from "./source-board-meta-editors";
import { SourceBoardReply } from "./source-board-reply";
import type { SourceBoardReplyProps } from "./source-board-reply";
import type { SourceBoardWorktreeDialogProps } from "./source-board-view";

type PreviewHost = Partial<Pick<ReferencePreviewProps, "commentAttachments" | "threadActions" | "commentActions" |
  "onOpenStackLayer" | "sourceControlProvider" | "repositoryReadContext" | "referenceLinks" | "onOpenLink" | "rewriteMarkdown" | "reviewWrites" |
  "baseChange" | "trackerDescriptor" | "display" | "onDisplayChange" | "textDraft" | "onTextDraftChange">>;

export type BranchPullRequestPreviewProps = {
  directory: string;
  context: SourceControlReadContext;
  changeRequest: ChangeRequest;
  onChanged: () => Promise<void>;
  statusStack?: PullRequestStack | null;
  reference: RepositoryChangeRequestReference;
  detail?: CachedValue<RepositoryReferenceDetail>;
  latest?: CachedValue<RepositoryReferenceDetail>;
  now?: number;
  refreshDetail?: () => Promise<void>;
  refreshProviderReads?: () => Promise<void>;
  onSelectRevision?: (sha: string | null) => void;
  saveText?: (text: { title: string; body: string }) => Promise<void>;
  ownProject?: { id: string; path: string } | null;
  onWorktreeCreated?: (directory: string) => void;
  linksProject?: { id: string; path: string };
  previewHost?: PreviewHost;
  actions?: Omit<SourceBoardActionsProps, "item" | "project" | "context" | "onStartWorktree" | "onChanged" | "worktreeAvailable" |
    "stack" | "onStartOnTop" | "submitRequirements" | "submitRequirementsUnreadable" | "mergeable" | "branchWriteAccess">;
  links?: Omit<SourceBoardPullLinksProps, "pull" | "project" | "repository" | "context" | "projectOwnsDirectory" | "currentDirectory" | "revision" | "writeAccess">;
  checks?: Omit<SourceBoardChecksDialogProps, "pull" | "context" | "open" | "onOpenChange">;
  labels?: Omit<SourceBoardLabelsProps, "reference" | "context" | "onChanged">;
  reviewers?: Omit<SourceBoardReviewerPickerProps, "pull" | "detail" | "context" | "onChanged">;
  reply?: Omit<SourceBoardReplyProps, "reference" | "context" | "onRefresh" | "voteLabels" | "latestRevision" | "onLatestRevision">;
  renderWorktreeDialog?: (props: SourceBoardWorktreeDialogProps) => JSX.Element;
  worktree?: Omit<Parameters<typeof NewWorktreeDialog>[0], "open" | "onOpenChange" | "project" | "initialSourceBranch" | "onWorktreeCreated">;
  testID?: string;
};

const idle = { status: "idle" } as const;
const noAction = () => {};

export function BranchPullRequestPreview(props: BranchPullRequestPreviewProps) {
  const checks = signal(false);
  const onTop = signal(false);
  const revisionChoice = signal<{ key: string; sha: string } | null>(null);
  const key = () => JSON.stringify([props.context.provider, props.context.instance, props.context.repositoryId, props.context.bindingRevision, props.reference.number]);
  const revision = () => {
    const chosen = revisionChoice();
    return chosen?.key === key() ? chosen.sha : null;
  };
  const detail = () => props.detail ?? idle;
  const latest = () => props.latest ?? detail();
  const latestPull = () => {
    const current = latest();
    return current.status === "ready" ? current.value.pull : null;
  };
  const shownDetail = (): CachedValue<RepositoryReferenceDetail> => {
    const current = detail();
    const pull = current.status === "ready" ? current.value.pull : null;
    return current.status === "ready" && pull && pull.stack === undefined && props.statusStack !== undefined
      ? { status: "ready", value: { ...current.value, pull: { ...pull, stack: props.statusStack } } }
      : current;
  };
  const stack = () => {
    const current = shownDetail();
    return current.status === "ready" ? current.value.pull?.stack ?? null : props.statusStack ?? null;
  };
  const id = (part: string) => `${props.testID ?? "branch-pull"}-${part}`;
  const item = () => ({ source: "repository" as const, reference: props.reference });
  const linksProject = () => props.linksProject ?? { id: "", path: props.directory };
  const pinRefresh = () => {
    const { refreshDetail, onChanged } = props;
    return async () => { await Promise.all([refreshDetail?.(), onChanged()]); };
  };
  const pinChanged = () => {
    const refresh = pinRefresh();
    return () => { void refresh().catch(noAction); };
  };
  const refreshFromHost = async () => {
    const refresh = pinRefresh();
    await props.refreshProviderReads?.().catch(noAction);
    await refresh();
  };
  const selectRevision = (sha: string | null) => {
    revisionChoice.set(sha ? { key: key(), sha } : null);
    props.onSelectRevision?.(sha);
  };
  const revisions = () => {
    const values = latestPull()?.revisions;
    return values ? { revisions: values, selected: revision(), onSelect: selectRevision } : undefined;
  };
  const writable = () => {
    const current = detail();
    return current.status === "ready" ? current.value.writeAccess : undefined;
  };
  const saveText = async (text: { title: string; body: string }) => {
    const changed = pinChanged();
    await props.saveText?.(text);
    changed();
  };
  const WorktreeDialog = untracked(() => props.renderWorktreeDialog) ?? NewWorktreeDialog;
  const reply = <Each of={[key()]} key={(value) => value}>{() =>
    <SourceBoardReply {...props.reply} testID={id("reply")} reference={props.reference} context={props.context} onRefresh={pinChanged()}
      voteLabels={latestPull()?.voteLabels} latestRevision={latestPull()?.revisions?.at(-1)?.sha} onLatestRevision={revision() === null} />
  }</Each>;
  return <>
    <ReferencePreview {...props.previewHost} testID={id("preview")} item={item()} directory={props.directory} pullStatus={idle}
      trackerDetail={idle} repositoryDetail={shownDetail()} purpose="attach" pinned includeDiff={false} onIncludeDiffChange={noAction}
      now={props.now ?? Date.now()} revisionChoice={revisions()} onOpenChecks={() => checks.set(true)}
      onRefresh={refreshFromHost} onSaveText={props.saveText ? saveText : undefined}
      footer={<SourceBoardActions {...props.actions} testID={id("actions")} item={item()} project={null} context={props.context}
        onStartWorktree={noAction} onChanged={pinRefresh()} worktreeAvailable={false} stack={stack()}
        onStartOnTop={props.ownProject ? () => onTop.set(true) : undefined} submitRequirements={latestPull()?.submitRequirements}
        submitRequirementsUnreadable={latest().status === "error"} mergeable={props.changeRequest.mergeable ?? null} branchWriteAccess={branchWriteAllowed(detail())} />}
      stateMenu={canChangeReferenceState(props.reference, detail()) ? <SourceBoardStateMenuItems item={item()} context={props.context} onChanged={pinChanged()}
        runtime={props.actions?.runtime} capabilities={props.actions?.capabilities} /> : undefined}
      labelsControl={<SourceBoardLabels {...props.labels} reference={props.reference} context={props.context} onChanged={pinChanged()} />}
      reviewersControl={<SourceBoardReviewerPicker {...props.reviewers} pull={props.reference} detail={detail()} context={props.context} onChanged={pinChanged()} />}
      reply={reply}
      pullLinks={<SourceBoardPullLinks {...props.links} testID={id("links")} pull={props.reference} project={linksProject()}
        repository={null} context={props.context} projectOwnsDirectory={() => true} currentDirectory={linksProject().path}
        revision={revision()} writeAccess={writable()} />} />
    <SourceBoardChecksDialog {...props.checks} testID={id("checks-dialog")} pull={props.reference} context={props.context}
      open={checks()} onOpenChange={checks.set} />
    {props.ownProject ? <WorktreeDialog {...props.worktree} open={onTop()} onOpenChange={onTop.set}
      project={props.ownProject} initialSourceBranch={props.reference.head} onWorktreeCreated={props.onWorktreeCreated} /> : null}
  </>;
}
