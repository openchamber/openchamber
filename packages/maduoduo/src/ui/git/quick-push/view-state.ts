import { useGitQuickPushStore } from '@maduoduo/ui/stores/useGitQuickPushStore';

export const markQuickPushTaskReadyToContinue = (sessionId: string | null): void => {
  if (!sessionId) return;
  const task = useGitQuickPushStore.getState().tasks[sessionId];
  if (task?.stage !== 'conflict') return;
  useGitQuickPushStore.getState().updateTask(sessionId, {
    stage: 'ready-to-continue',
    statusKey: 'gitView.quickPush.status.readyToContinue',
  });
};
