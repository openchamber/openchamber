import * as React from 'react';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { useI18n } from '@/lib/i18n';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { runScheduledTaskNow, ScheduledTaskUncertainError, type ScheduledTask, type ScheduledTaskRun } from '@/lib/scheduledTasksApi';

export function useScheduledTaskRunRequest(listOwnerRef: React.RefObject<string>, selectedProjectRef: React.RefObject<string>) {
  const { t } = useI18n();
  const { confirm: confirmSendAgain, dismiss: dismissSendAgain, dialog: sendAgainDialog } = useConfirmDialog();

  const requestRun = React.useCallback(async (projectID: string, task: ScheduledTask): Promise<ScheduledTaskRun | null> => {
    const isCurrentRuntime = captureRuntimeInstance();
    const stillShown = () => isCurrentRuntime() && listOwnerRef.current === projectID && selectedProjectRef.current === projectID;
    try {
      return await runScheduledTaskNow(projectID, task.id);
    } catch (error) {
      if (!(error instanceof ScheduledTaskUncertainError)) throw error;
      if (!stillShown()) return null;
      const confirmed = await confirmSendAgain({
        title: t('sessions.scheduledTasks.dialog.confirm.sendAgainTitle'),
        message: t('sessions.scheduledTasks.dialog.confirm.sendAgainMessage', { taskName: task.name }),
        action: t('sessions.scheduledTasks.dialog.actions.sendAgain'),
      });
      return confirmed && stillShown() ? runScheduledTaskNow(projectID, task.id, error.token) : null;
    }
  }, [confirmSendAgain, listOwnerRef, selectedProjectRef, t]);

  return { requestRun, dismissSendAgain, sendAgainDialog };
}
