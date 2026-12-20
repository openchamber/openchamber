import React from 'react';

import { isVSCodeRuntime } from '@/lib/desktop';
import { guardGuestPageLeave } from '@/lib/guests/page-dirty';
import { afterDelay } from '@/lib/timing/afterDelay';
import { selectWorkflowsShown } from '@/lib/workflows/availability';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { WorkflowRun } from './model';
import { openWorkflowRunInPanel, workflowPanelAvailable } from './panel';
import { useWorkflowRunsStore } from './store';

const NONE: WorkflowRun[] = [];
const DIRECTORIES_PER_READ = 100;

export const openQuestionOf = (run: WorkflowRun) => run.questions.find((question) => !question.answer) ?? null;

export const useTriggeredRunsAskingYou = (): WorkflowRun[] => {
  const shown = useUIStore(selectWorkflowsShown);
  const available = shown && workflowPanelAvailable();
  const directories = useProjectsStore((state) => state.projects.map((project) => project.path).join('\n'));
  const loadDirectory = useWorkflowRunsStore((state) => state.loadDirectory);
  const runs = useWorkflowRunsStore((state) => state.bySession['']?.runs ?? NONE);
  React.useEffect(() => {
    if (!available || !directories) return;
    const all = directories.split('\n');
    for (let start = 0; start < all.length; start += DIRECTORIES_PER_READ) void loadDirectory(all.slice(start, start + DIRECTORIES_PER_READ));
  }, [available, directories, loadDirectory]);
  return React.useMemo(
    () => (available ? runs.filter((run) => (run.state === 'running' || run.state === 'waiting') && openQuestionOf(run)) : NONE),
    [available, runs],
  );
};

const LINK_WAIT_MS = 10_000;

const openRunNow = (directory: string, runId: string) => {
  guardGuestPageLeave(() => {
    useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: directory });
    void openWorkflowRunInPanel(directory, `directory:${directory}`, runId);
  });
};

export const openTriggeredRunFromLink = (directory: string, runId: string): void => {
  if (isVSCodeRuntime()) return;
  if (workflowPanelAvailable()) {
    openRunNow(directory, runId);
    return;
  }
  let cancel = () => {};
  const unsubscribe = useUIStore.subscribe(() => {
    if (!workflowPanelAvailable()) return;
    unsubscribe();
    cancel();
    openRunNow(directory, runId);
  });
  cancel = afterDelay(LINK_WAIT_MS, unsubscribe);
};

export const openTriggeredRun = (run: WorkflowRun): void => openTriggeredRunFromLink(run.directory, run.id);
