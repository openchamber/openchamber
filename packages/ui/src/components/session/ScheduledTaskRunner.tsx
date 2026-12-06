import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { ScheduledTask } from '@/lib/scheduledTasksApi';
import { otherRunnerOf, type AccountDevices } from './scheduledTaskDevice';

type RunnerProps = { task: ScheduledTask; devices: AccountDevices | null };

export function ScheduledTaskRunnerLine({ task, devices }: RunnerProps) {
  const { t } = useI18n();
  const runner = otherRunnerOf(task, devices);
  if (!runner) return null;
  return (
    <div className="typography-micro flex min-w-0 items-center gap-1 text-muted-foreground">
      <Icon name="computer" className="h-3 w-3 shrink-0" />
      <span className="truncate">
        {runner.name ? t('sessions.scheduledTasks.dialog.runsOn.device', { device: runner.name }) : t('sessions.scheduledTasks.dialog.runsOn.unknown')}
      </span>
    </div>
  );
}

export function RunHereButton({ task, devices, disabled, onRunHere }: RunnerProps & { disabled: boolean; onRunHere: () => void }) {
  const { t } = useI18n();
  if (!otherRunnerOf(task, devices)) return null;
  return (
    <Button variant="ghost" size="sm" onClick={onRunHere} disabled={disabled}>
      <Icon name="computer" className="h-4 w-4" /> {t('sessions.scheduledTasks.dialog.actions.runHere')}
    </Button>
  );
}
