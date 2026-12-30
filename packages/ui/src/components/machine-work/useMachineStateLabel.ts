import { useI18n } from '@/lib/i18n';
import type { MachineActivity } from '@/lib/locations/nodes-api';

export function useMachineStateLabel(activity: MachineActivity) {
  const { t } = useI18n();
  return activity?.kind === 'disk'
    ? t('settings.machines.disk', { gb: Math.floor(activity.bytes / 1024 ** 3 * 10) / 10 })
    : activity?.kind === 'running'
      ? t(activity.count === 1 ? 'settings.machines.runningOne' : 'settings.machines.running', { count: activity.count })
      : t(`settings.machines.${activity?.kind ?? 'unknown'}`);
}
