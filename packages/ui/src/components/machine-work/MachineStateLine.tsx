import { useI18n } from '@/lib/i18n';
import type { AutoChoice, MachineActivity } from '@/lib/locations/nodes-api';
import { useMachineStateLabel } from './useMachineStateLabel';

const metadata = 'block truncate typography-micro font-normal text-muted-foreground';

export function MachineStateLine({ activity }: { activity: MachineActivity }) {
  return <span dir="auto" className={metadata}>{useMachineStateLabel(activity)}</span>;
}

export function AutoExplanation({ choice }: { choice?: AutoChoice | null }) {
  const { t } = useI18n();
  if (!choice?.target) {
    const reason = t(choice ? 'chat.chatInput.machines.autoNone' : 'settings.machines.unknown');
    return <span title={reason}>{reason}</span>;
  }
  const name = choice.target.kind === 'node' ? choice.target.name : t('settings.machines.thisComputer');
  const reason = t(`settings.machines.reason.${choice.reason ?? 'unknown'}`);
  return <span title={`${name} · ${reason}`}><bdi>{name}</bdi> · {reason}</span>;
}
