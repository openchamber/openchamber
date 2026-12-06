import React from 'react';
import { z } from 'zod';

import { canUseElectronDesktopIPC, invokeDesktop, isDesktopShell } from '@/lib/desktop';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { openTriggeredRunFromLink } from '@/lib/workflows/triggered';

const workflowRunClickSchema = z.object({
  runId: z.string().min(1),
  directory: z.string().min(1),
  runtimeKey: z.string().min(1).optional(),
});

type WorkflowRunClick = z.infer<typeof workflowRunClickSchema>;

const openClickedRun = ({ runId, directory, runtimeKey }: WorkflowRunClick): void => {
  if (!runtimeKey || runtimeKey === getRuntimeKey() || !canUseElectronDesktopIPC()) {
    openTriggeredRunFromLink(directory, runId);
    return;
  }
  void invokeDesktop('desktop_open_host_workflow_run', { runtimeKey, runId, directory })
    .catch((error) => console.warn('[desktop] failed to open the workflow run on its host', error));
};

export const useDesktopWorkflowRunClicks = (): void => {
  React.useEffect(() => {
    if (!isDesktopShell()) return undefined;
    const handler = (event: Event) => {
      const click = workflowRunClickSchema.safeParse(event instanceof CustomEvent ? event.detail : null);
      if (click.success) openClickedRun(click.data);
    };
    const takeWaiting = () => {
      if (!canUseElectronDesktopIPC()) return;
      void invokeDesktop('desktop_take_pending_workflow_run').then((pending) => {
        const click = workflowRunClickSchema.safeParse(pending);
        if (click.success) openClickedRun(click.data);
      }, (error) => {
        console.warn('[desktop] failed to read the pending workflow run', error);
      });
    };
    window.addEventListener('openchamber:open-workflow-run', handler);
    window.addEventListener('openchamber:workflow-run-waiting', takeWaiting);
    takeWaiting();
    return () => {
      window.removeEventListener('openchamber:open-workflow-run', handler);
      window.removeEventListener('openchamber:workflow-run-waiting', takeWaiting);
    };
  }, []);
};
