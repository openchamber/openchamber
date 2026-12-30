import { useI18n } from '@/lib/i18n';
import type { AutoChoice, MachineActivity } from '@/lib/locations/nodes-api';

const metadata = 'block truncate typography-micro font-normal text-muted-foreground';

export function MachineStateLine({ activity }: { activity: MachineActivity }) {
  const { t } = useI18n();
  const label = activity?.kind === 'disk'
    ? t('settings.machines.disk', { gb: Math.floor(activity.bytes / 1024 ** 3 * 10) / 10 })
    : activity?.kind === 'running'
      ? t(activity.count === 1 ? 'settings.machines.runningOne' : 'settings.machines.running', { count: activity.count })
      : t(`settings.machines.${activity?.kind ?? 'unknown'}`);
  return <span dir="auto" className={metadata}>{label}</span>;
}

export function AutoExplanation({ choice }: { choice?: AutoChoice | null }) {
  const { t } = useI18n();
  if (!choice?.target) return <span className={metadata}>{t(choice ? 'chat.chatInput.machines.autoNone' : 'settings.machines.unknown')}</span>;
  const name = choice.target.kind === 'node' ? choice.target.name : t('settings.machines.thisComputer');
  return <span className={metadata}><bdi>{name}</bdi> · {t(`settings.machines.reason.${choice.reason ?? 'unknown'}`)}</span>;
}
