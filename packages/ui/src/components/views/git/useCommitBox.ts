import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import { toast } from '@/components/ui';
import {
  readGitViewSnapshot, rememberGitViewSnapshot, subscribeGitViewSnapshots, type GitViewSnapshot,
} from '@/components/views/gitViewSnapshots';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { BoundGitNetworkOperationError, GitOperationResultError } from '@/lib/boundGitNetworkOperation';
import { generateCommitMessage } from '@/lib/gitApi';
import { useI18n } from '@/lib/i18n';
import { PendingGitOperationError } from '@/lib/source-control/git-operation-recovery';
import { useGitStore } from '@/stores/useGitStore';
import { captureGitActionRuntime } from './gitActionRuntime';
import { gitRequestErrorMessage } from './gitRequestErrorMessage';
import type { useCommitCelebration } from './useCommitCelebration';
import type { useGitOperationRecovery } from './useGitOperationRecovery';
import type { useGitPublishChooser } from './useGitPublishChooser';

type CommitKind = 'commit' | 'commitAndPush';
type Draft = Pick<GitViewSnapshot, 'commitMessage' | 'generatedHighlights'>;
type CommitOptions = { pushAfter?: boolean; origin?: HTMLElement };

const NO_DRAFT: GitViewSnapshot = { commitMessage: '', generatedHighlights: [] };

const draftOf = (directory: string | null | undefined): GitViewSnapshot => (
  (directory ? readGitViewSnapshot(directory) : null) ?? NO_DRAFT
);

const writeDraft = (directory: string, change: Partial<Draft>): void => {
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
  recovery: Pick<ReturnType<typeof useGitOperationRecovery>, 'start'>;
  publish: Pick<ReturnType<typeof useGitPublishChooser>, 'prepare' | 'errorMessage'>;
  celebration: ReturnType<typeof useCommitCelebration>;
  subjectFor: (subject: string) => string;
  describeResult: (directory: string, message: string) => string;
  setPublishing: (directory: string, publishing: boolean) => void;
  onCommitted: () => void;
  onGenerated: () => void;
}) {
  const { directory, stagedPaths, logMaxCount, recovery, publish, celebration, subjectFor, describeResult, setPublishing, onCommitted, onGenerated } = options;
  const { git } = useRuntimeAPIs();
  const { t } = useI18n();
  const { fetchStatus, fetchBranches, fetchLog, bumpIndexRevision } = useGitStore(useShallow((state) => ({
    fetchStatus: state.fetchStatus,
    fetchBranches: state.fetchBranches,
    fetchLog: state.fetchLog,
    bumpIndexRevision: state.bumpIndexRevision,
  })));
  const draft = React.useSyncExternalStore(subscribeGitViewSnapshots, () => draftOf(directory));
  const [committingIn, setCommittingIn] = usePerRepository<CommitKind>();
  const [generatingIn, setGeneratingIn] = usePerRepository<true>();
  const shownRef = React.useRef(directory);
  shownRef.current = directory;

  const setCommitMessage = React.useCallback((next: string | ((current: string) => string)) => {
    if (!directory) return;
    writeDraft(directory, { commitMessage: next instanceof Function ? next(draftOf(directory).commitMessage) : next });
  }, [directory]);
  const clearGeneratedHighlights = React.useCallback(() => {
    if (directory && draftOf(directory).generatedHighlights.length > 0) writeDraft(directory, { generatedHighlights: [] });
  }, [directory]);

  const refreshAfter = async (repository: string, onBackgroundSettled?: () => void) => {
    const background = Promise.allSettled([fetchBranches(repository, git), fetchLog(repository, git, logMaxCount)]);
    if (onBackgroundSettled) void background.then(onBackgroundSettled);
    await fetchStatus(repository, git).catch(() => undefined);
  };

  const commit = async ({ pushAfter, origin }: CommitOptions = {}) => {
    if (!directory) return;
    const message = draftOf(directory).commitMessage.trim();
    if (!message) {
      toast.error(t('gitView.toast.enterCommitMessage'));
      return;
    }
    const files = [...stagedPaths].sort();
    if (files.length === 0) {
      toast.error(t('gitView.toast.stageFileToCommit'));
      return;
    }

    const named = (text: string) => describeResult(directory, text);
    setCommittingIn(directory, pushAfter ? 'commitAndPush' : 'commit');
    const pushRecovery = pushAfter ? recovery.start() : null;
    let outcome: 'pending' | 'local' | 'published' = 'pending';
    const { isCurrentVisit, inVisit } = captureGitActionRuntime(directory, git);
    try {
      if (!git.createGitCommit) throw new Error('Git commit is unavailable on this runtime');
      const created = await inVisit(git.createGitCommit(directory, message, { files, stageFiles: [] }));
      outcome = 'local';
      bumpIndexRevision(directory);
      bumpIndexRevision(directory);
      const deletion = celebration.committed(created.summary, { pushAfter, origin, named });
      writeDraft(directory, { commitMessage: '', generatedHighlights: [] });

      if (pushAfter) {
        if (!pushRecovery) {
          toast.warning(named(t('gitView.publish.commitKept')));
          await refreshAfter(directory);
          return;
        }
        const executePush = await inVisit(publish.prepare('push', { onOperation: pushRecovery.onOperation, isCurrentVisit }));
        setPublishing(directory, true);
        await inVisit(executePush());
        outcome = 'published';
        celebration.pushed({ deletion, origin, named });
      }
      await refreshAfter(directory, onCommitted);
    } catch (err) {
      if (pushAfter && outcome === 'local') toast.warning(named(t('gitView.publish.commitKept')));
      if (err instanceof GitOperationResultError || err instanceof PendingGitOperationError) {
        if (err instanceof GitOperationResultError && err.read.availability === 'available') {
          toast.error(named(t('gitView.toast.pushFailed')), { description: err.message || undefined });
        }
        await refreshAfter(directory);
        return;
      }
      if (err instanceof BoundGitNetworkOperationError && err.code === 'stale-runtime') return;
      if (err instanceof BoundGitNetworkOperationError && publish.errorMessage(err)) {
        toast.info(named(publish.errorMessage(err) ?? ''));
        await refreshAfter(directory);
        return;
      }
      if (pushAfter) await inVisit(refreshAfter(directory));
      const failure = err instanceof BoundGitNetworkOperationError
        ? err.code === 'contributor-publish-cancelled-after-update'
          ? t('gitView.toast.contributorPublishCancelledAfterUpdate')
          : err.code === 'contributor-publish-cancelled'
            ? t('gitView.toast.contributorPublishCancelled')
            : t('gitView.toast.syncActionFailed', { action: t('gitView.sync.syncChanges') })
        : err instanceof Error ? gitRequestErrorMessage(err, t) : t('gitView.toast.createCommitFailed');
      toast.error(named(failure));
    } finally {
      pushRecovery?.finish();
      setCommittingIn(directory, null);
      if (pushAfter) setPublishing(directory, false);
    }
  };

  const generate = async () => {
    if (!directory) return;
    const files = [...stagedPaths].sort();
    if (files.length === 0) {
      toast.error(t('gitView.toast.stageFileToDescribe'));
      return;
    }
    console.error('[git-generation][browser] generate button clicked', { directory, selectedFiles: files.length });

    setGeneratingIn(directory, true);
    try {
      const { message } = await generateCommitMessage(directory, files);
      const subject = message.subject?.trim() ?? '';
      const generatedHighlights = Array.isArray(message.highlights) ? message.highlights : [];
      writeDraft(directory, subject ? { commitMessage: subjectFor(subject), generatedHighlights } : { generatedHighlights });
      if (shownRef.current === directory) onGenerated();
    } catch (error) {
      console.error('[git-generation][browser] GitView generate handler failed', {
        message: error instanceof Error ? error.message : String(error),
        error,
      });
      toast.error(error instanceof Error ? error.message : t('gitView.toast.generateCommitMessageFailed'));
    } finally {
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
