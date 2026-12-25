import type { JSX } from "nsh";

import type { CachedValue } from "@/components/references/referenceCache";
import type { ReferenceCommentActions, ReferenceThreadActions } from "@/components/references/ReferenceComments";
import type { CommentAttachments } from "@/components/references/ReferenceCommentsSection";
import type { ReferenceLinks } from "@/components/references/referenceLinks";
import { relativeTimeOf, type ReferencePickerItem } from "@/components/references/referencePickerItems";
import type {
  ChangeRequestListStatus,
  CISummary,
  PullRequestStackLayer,
  RepositoryReference,
  RepositoryReferenceDetail,
  TrackerItem,
  TrackerItemSummary,
} from "@/lib/api/types";
import { getRuntimeKey } from "@/lib/runtime-switch";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { TrackerDescriptor } from "@/lib/trackers/types";

import { t } from "../lib/i18n";
import type { ReferenceMarkdown } from "./collapsed-body";
import type { ReferenceBranchRowProps } from "./reference-branch-row";
import type { RevisionChoice } from "./reference-pull-details";
import type { ReferenceReviewsProps } from "./reference-reviews";

export type StateLookIcon = string;
export const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

export const tokenOf = (cssColor: string) => cssColor.match(/^var\(--(.+)\)$/)?.[1] ?? "muted-foreground";

export type ReferencePreviewPurpose = "attach" | "worktree";

export type ReferencePreviewDisplay = { newestFirst: boolean; collapseDescription: boolean };

export type RepositoryReadContext = { provider: string; instance: string; accountId: string } | "missing" | null;

export type TextDraft = { title: string; body: string };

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
  onOpenLink?: ReferenceMarkdown["openLink"];
  textDraft?: TextDraft;
  onTextDraftChange?: (reference: RepositoryReference, draft: TextDraft | null) => void;
  testID?: string;
};

export const DEFAULT_DISPLAY: ReferencePreviewDisplay = { newestFirst: false, collapseDescription: false };

export const textDraftKey = (reference: { provider: string; url: string }) => JSON.stringify([getRuntimeKey(), reference.provider, reference.url]);

export const relativeLabel = (iso: string | null | undefined, now: number) => {
  const relative = relativeTimeOf(iso, now);
  if (!relative) return null;
  return relative.key === "common.relative.justNow" ? t(relative.key) : t(relative.key, { count: relative.count });
};

export const sendsLabel = (kind: RepositoryReference["kind"], purpose: ReferencePreviewPurpose) => {
  if (purpose === "worktree") {
    if (kind === "pull") return t("references.picker.preview.worktree.pull");
    if (kind === "discussion") return t("references.picker.preview.worktree.discussion");
    return t("references.picker.preview.worktree.issue");
  }
  if (kind === "pull") return t("references.picker.preview.sends.pull");
  if (kind === "discussion") return t("references.picker.preview.sends.discussion");
  return t("references.picker.preview.sends.issue");
};

export const mapDetail = <T, R>(state: CachedValue<T>, map: (value: T) => R): CachedValue<R> =>
  state.status === "ready" ? { status: "ready", value: map(state.value) } : state;

const NO_CHECKS: CachedValue<CISummary | null> = { status: "ready", value: null };

export const previewChecks = (
  reference: RepositoryReference,
  pullStatus: CachedValue<ChangeRequestListStatus | null>,
  detail: CachedValue<RepositoryReferenceDetail>,
): CachedValue<CISummary | null> => {
  if (reference.kind !== "pull" || reference.state !== "open") return NO_CHECKS;
  if (pullStatus.status === "ready" && pullStatus.value?.checks) return { status: "ready", value: pullStatus.value.checks };
  return mapDetail(detail, (value) => value.pull?.checks ?? null);
};
