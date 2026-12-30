import { MachineStateLine } from './MachineStateLine';
import { useMachineList } from '@/hooks/useMachineList';
import { MachineIcon } from '@/components/icon/MachineIcon';
import { useI18n } from '@/lib/i18n';
import { useMachines } from '@/hooks/useMachines';
import type { NodeMark } from '@/lib/locations/nodes-store';

const ROW_CLASS = 'flex min-h-9 min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-start hover:bg-[var(--interactive-hover)] focus-visible:bg-[var(--interactive-hover)] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60';

export function MachinePicker({ onPick }: { onPick: (machine: NodeMark) => void }) {
  const { t } = useI18n();
  const machines = useMachines();
  const { activityFor } = useMachineList();
  if (machines.length === 0) return <p className="typography-meta text-muted-foreground">{t('machineWork.picker.none')}</p>;
  return (
    <div className="flex flex-col gap-0.5">
      {machines.map((machine) => (
        <button key={machine.id} type="button" className={ROW_CLASS} disabled={machine.reach !== 'online'} onClick={() => onPick(machine)}>
          <MachineIcon nodeId={machine.id} className="size-4 shrink-0 text-muted-foreground" />
          <span dir="auto" className="min-w-0 flex-1 truncate typography-ui-label text-foreground">{machine.name}
            <MachineStateLine activity={machine.reach === 'online' ? activityFor(machine.id) : undefined} />
          </span>
          {machine.reach !== 'online' && <span className="shrink-0 typography-micro text-muted-foreground">{t(machine.reach === 'checking' ? 'desktopHostSwitcher.status.checking' : 'machineWork.picker.offline')}</span>}
        </button>
      ))}
    </div>
  );
}
