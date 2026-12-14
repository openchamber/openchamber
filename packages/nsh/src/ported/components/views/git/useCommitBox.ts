import React from "react";
import type { ViewRef } from "nsh";

import { gitRequestErrorMessage } from "@/components/views/git/gitRequestErrorMessage";
import {
  readGitViewSnapshot, rememberGitViewSnapshot, subscribeGitViewSnapshots, type GitViewSnapshot,
} from "@/components/views/gitViewSnapshots";
import type { useGitOperationRecovery } from "@/components/views/git/useGitOperationRecovery";
import type { useGitPublishChooser } from "@/components/views/git/useGitPublishChooser";
import type { GitAPI } from "@/lib/api/types";

import { t } from "../../../../lib/i18n";
import { toast } from "../../../../ui/toast";

type CommitKind = "commit" | "commitAndPush";
type Draft = Pick<GitViewSnapshot, "commitMessage" | "generatedHighlights">;
type CommitOptions = { pushAfter?: boolean; origin?: ViewRef };
type RepositoryReads = {
  fetchStatus: (directory: string) => Promise<void>;
  fetchBranches: (directory: string) => Promise<void>;
  fetchLog: (directory: string, maxCount: number) => Promise<void>;
  bumpIndexRevision: (directory: string) => void;
};
type Feedback = { origin?: ViewRef; named: (message: string) => string };
type PushFailure =
  | { kind: "result"; description?: string }
  | { kind: "pending" | "stale-runtime" | "contributor-cancelled" | "contributor-cancelled-after-update" | "bound" }
  | { kind: "informational"; message: string };

const NO_DRAFT: GitViewSnapshot = { commitMessage: "", generatedHighlights: [] };
const draftOf = (directory: string | null | undefined): GitViewSnapshot =>
  (directory ? readGitViewSnapshot(directory) : null) ?? NO_DRAFT;

const writeDraft = (directory: string, change: Partial<Draft>) => {
  rememberGitViewSnapshot(directory, { ...draftOf(directory), ...change, directory });
};

export function usePerRepository<Value>(): [(directory: string | null | undefined) => Value | null, (directory: string, value: Value | null) => void] {
  const [values, setValues] = React.useState<ReadonlyMap<string, Value>>(() => new Map());
  const valueOf = React.useCallback(
    (directory: string | null | undefined) => (directory ? values.get(directory) ?? null : null),
    [values],
  );
  const setIn = React.useCallback((directory: string, value: Value | null) => {
    setValues((previous) => {
      if ((previous.get(directory) ?? null) === value) return previous;
      const next = new Map(previous);
      if (value === null) next.delete(directory);
      else next.set(directory, value);
      return next;
    });
  }, []);
  return [valueOf, setIn];
}

export function useCommitBox(options: {
  directory: string | null | undefined;
  stagedPaths: readonly string[];
  logMaxCount: number;
  recovery: Pick<ReturnType<typeof useGitOperationRecovery>, "start">;
  publish: {
    prepare: (
      ...args: Parameters<ReturnType<typeof useGitPublishChooser>["prepare"]>
    ) => Promise<() => Promise<void>>;
  };
  celebration: {
    committed: (summary: { insertions: number; deletions: number }, feedback: Feedback & { pushAfter?: boolean }) => boolean;
    pushed: (feedback: Feedback & { deletion: boolean }) => void;
  };
  git: Pick<GitAPI, "createGitCommit">;
  repositoryReads: RepositoryReads;
  generateCommitMessage: NonNullable<GitAPI["generateCommitMessage"]>;
  classifyPushError: (error: Error) => PushFailure | undefined;
  subjectFor: (subject: string) => string;
  describeResult: (directory: string, message: string) => string;
  setPublishing: (directory: string, publishing: boolean) => void;
  onCommitted: () => void;
  onGenerated: () => void;
}) {
  const {
    directory, stagedPaths, logMaxCount, recovery, publish, celebration, git, repositoryReads,
    generateCommitMessage, classifyPushError, subjectFor, describeResult, setPublishing, onCommitted, onGenerated,
  } = options;
  const { fetchStatus, fetchBranches, fetchLog, bumpIndexRevision } = repositoryReads;
  const draft = React.useSyncExternalStore(subscribeGitViewSnapshots, () => draftOf(directory));
  const [committingIn, setCommittingIn] = usePerRepository<CommitKind>();
  const [generatingIn, setGeneratingIn] = usePerRepository<true>();
  const activeCommits = React.useRef(new Set<string>());
  const activeGenerations = React.useRef(new Set<string>());
  const shownRef = React.useRef(directory);
  shownRef.current = directory;

  const setCommitMessage = React.useCallback((next: string | ((current: string) => string)) => {
    if (directory) writeDraft(directory, { commitMessage: next instanceof Function ? next(draftOf(directory).commitMessage) : next });
  }, [directory]);

  const clearGeneratedHighlights = React.useCallback(() => {
    if (directory && draftOf(directory).generatedHighlights.length > 0) writeDraft(directory, { generatedHighlights: [] });
  }, [directory]);

  const refreshAfter = async (repository: string, onBackgroundSettled?: () => void) => {
    const background = Promise.allSettled([fetchBranches(repository), fetchLog(repository, logMaxCount)]);
    if (onBackgroundSettled) void background.then(onBackgroundSettled);
    await fetchStatus(repository).catch(() => undefined);
  };

  const commit = async ({ pushAfter, origin }: CommitOptions = {}) => {
    if (!directory || activeCommits.current.has(directory)) return;
    const message = draftOf(directory).commitMessage.trim();
    if (!message) {
      toast.error(t("gitView.toast.enterCommitMessage"));
      return;
    }
    const files = [...stagedPaths].sort();
    if (files.length === 0) {
      toast.error(t("gitView.toast.stageFileToCommit"));
      return;
    }

    const named = (text: string) => describeResult(directory, text);
    activeCommits.current.add(directory);
    setCommittingIn(directory, pushAfter ? "commitAndPush" : "commit");
    let pushRecovery: ReturnType<typeof recovery.start> = null;
    let outcome: "pending" | "local" | "published" = "pending";
    try {
      pushRecovery = pushAfter ? recovery.start() : null;
      if (!git.createGitCommit) {
        toast.error(named(t("gitView.toast.createCommitFailed")));
        return;
      }
      const created = await git.createGitCommit(directory, message, { files, stageFiles: [] });
      outcome = "local";
      bumpIndexRevision(directory);
      writeDraft(directory, { commitMessage: "", generatedHighlights: [] });
      const deletion = celebration.committed(created.summary, { pushAfter, origin, named });

      if (pushAfter) {
        if (!pushRecovery) {
          toast.warning(named(t("gitView.publish.commitKept")));
          await refreshAfter(directory);
          return;
        }
        const executePush = await publish.prepare("push", { onOperation: pushRecovery.onOperation });
        setPublishing(directory, true);
        await executePush();
        outcome = "published";
        celebration.pushed({ deletion, origin, named });
      }
      await refreshAfter(directory, onCommitted);
    } catch (error) {
      if (pushAfter && outcome === "local") toast.warning(named(t("gitView.publish.commitKept")));
      const failure = error instanceof Error ? classifyPushError(error) : undefined;
      if (failure?.kind === "stale-runtime") return;
      if (failure?.kind === "result" || failure?.kind === "pending" || failure?.kind === "informational") {
        if (failure.kind === "result" && failure.description !== undefined) {
          toast.error(named(t("gitView.toast.pushFailed")), { description: failure.description || undefined });
        }
        if (failure.kind === "informational") toast.info(named(failure.message));
        await refreshAfter(directory);
        return;
      }
      if (pushAfter) await refreshAfter(directory);
      const message = failure?.kind === "contributor-cancelled-after-update"
        ? t("gitView.toast.contributorPublishCancelledAfterUpdate")
        : failure?.kind === "contributor-cancelled"
          ? t("gitView.toast.contributorPublishCancelled")
          : failure?.kind === "bound"
            ? t("gitView.toast.syncActionFailed", { action: t("gitView.sync.syncChanges") })
            : error instanceof Error ? gitRequestErrorMessage(error, () => t("gitView.toast.remoteUrlUserinfo")) : t("gitView.toast.createCommitFailed");
      toast.error(named(message));
    } finally {
      pushRecovery?.finish();
      activeCommits.current.delete(directory);
      setCommittingIn(directory, null);
      if (pushAfter) setPublishing(directory, false);
    }
  };

  const generate = async () => {
    if (!directory || activeGenerations.current.has(directory)) return;
    const files = [...stagedPaths].sort();
    if (files.length === 0) {
      toast.error(t("gitView.toast.stageFileToDescribe"));
      return;
    }
    activeGenerations.current.add(directory);
    setGeneratingIn(directory, true);
    try {
      const { message } = await generateCommitMessage(directory, files);
      const subject = message.subject?.trim() ?? "";
      const generatedHighlights = Array.isArray(message.highlights) ? message.highlights : [];
      writeDraft(directory, subject ? { commitMessage: subjectFor(subject), generatedHighlights } : { generatedHighlights });
      if (shownRef.current === directory) onGenerated();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("gitView.toast.generateCommitMessageFailed"));
    } finally {
      activeGenerations.current.delete(directory);
      setGeneratingIn(directory, null);
    }
  };

  return {
    commitMessage: draft.commitMessage,
    generatedHighlights: draft.generatedHighlights,
    setCommitMessage,
    clearGeneratedHighlights,
    commitAction: committingIn(directory),
    isGeneratingMessage: generatingIn(directory) === true,
    commit,
    generate,
  };
}
