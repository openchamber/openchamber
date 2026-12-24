import type { JSX } from "nsh";

import { gitRequestErrorMessage } from "@/components/views/git/gitRequestErrorMessage";
import type { ContributorDestinationCandidate } from "@/components/views/git/contributorDestination";
import type { GitNetworkOperation, GitPushReviewIntent } from "@/lib/api/types";
import type { GitOperationRead, GitPublishContext, GitPublishTargets } from "@/lib/boundGitNetworkOperation";

import { t, translate } from "../lib/i18n";
import { ContributorDestinationDialog } from "./contributor-destination-dialog";
import { PublishDialog } from "./publish-dialog";
import { toast } from "./toast";

export type BranchPushOperation = {
  onOperation: (read: GitOperationRead) => void;
  isCurrent: () => boolean;
  finish: () => void;
};

export type BranchPushFailure =
  | { kind: "stale" }
  | { kind: "review-option-invalid" }
  | { kind: "message"; message: string | null }
  | { kind: "result"; description: string | undefined }
  | { kind: "other" };

type BranchPushTransferResult = GitNetworkOperation | null | void;

export type BranchPushDeps = {
  startOperation?: () => BranchPushOperation | null;
  preparePush?: (options: { onOperation: BranchPushOperation["onOperation"] }) => Promise<() => Promise<BranchPushTransferResult>>;
  reviewPush?: (review: GitPushReviewIntent, onOperation: BranchPushOperation["onOperation"]) => Promise<BranchPushTransferResult>;
  classifyFailure?: (error: Error) => BranchPushFailure;
  publishContext?: GitPublishContext | null;
  onPublishSelect?: (targets: GitPublishTargets | null) => void;
  confirmDialog?: JSX.Element;
  contributorCandidates?: ContributorDestinationCandidate[] | null;
  onContributorSelect?: (name: string | null) => void;
};

export function useBranchPush(directory: string | null, _branch: string | undefined, deps: BranchPushDeps = {}) {
  const run = async (failed: string, transfer?: (operation: BranchPushOperation) => Promise<BranchPushTransferResult>): Promise<boolean> => {
    const { classifyFailure } = deps;
    const operation = deps.startOperation?.() ?? null;
    if (!operation) {
      toast.info(t("gitView.pr.toast.gitBusy"));
      return false;
    }
    try {
      if (!transfer) {
        toast.error(failed);
        return false;
      }
      await transfer(operation);
      return operation.isCurrent();
    } catch (caught) {
      const failure = caught instanceof Error ? classifyFailure?.(caught) : undefined;
      if (failure?.kind === "stale") return false;
      if (failure?.kind === "review-option-invalid") {
        toast.info(t("gitView.change.push.invalidOption"));
        return false;
      }
      if (failure?.kind === "message") {
        if (failure.message) toast.info(failure.message);
        else toast.error(failed);
        return false;
      }
      if (failure?.kind === "result") {
        toast.error(failed, { description: failure.description || undefined });
        return false;
      }
      toast.error(failed, { description: caught instanceof Error ? gitRequestErrorMessage(caught, translate) : String(caught) });
      return false;
    } finally {
      operation.finish();
    }
  };

  const push = (): Promise<boolean> => {
    const prepare = deps.preparePush;
    return run(t("gitView.toast.syncActionFailed", { action: t("gitView.publish.title") }), prepare && (async ({ onOperation }) => {
      const execute = await prepare({ onOperation });
      await execute();
    }));
  };

  const pushForReview = (review: GitPushReviewIntent): Promise<boolean> => {
    if (!directory) return Promise.resolve(false);
    const reviewPush = deps.reviewPush;
    return run(t("gitView.change.push.toast.failed"), reviewPush && (({ onOperation }) => reviewPush(review, onOperation)));
  };

  const dialogs = (
    <>
      {() => {
        const context = deps.publishContext;
        return context ? <PublishDialog context={context} onSelect={(targets: GitPublishTargets | null) => deps.onPublishSelect?.(targets)} /> : null;
      }}
      {deps.confirmDialog ?? null}
      <ContributorDestinationDialog candidates={deps.contributorCandidates ?? null} onSelect={(name: string | null) => deps.onContributorSelect?.(name)} />
    </>
  );

  return { push, pushForReview, dialogs };
}
