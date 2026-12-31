import { MachineStateLine } from '@/components/machine-work/MachineStateLine';
import { useMachineList } from '@/hooks/useMachineList';
import { MachineIcon } from '@/components/icon/MachineIcon';
import { openMachineWorkDialog } from '@/components/machine-work/machineWorkDialogState';
import { useMachines } from '@/hooks/useMachines';
import { useI18n } from '@/lib/i18n';
import { nodeProjectsOn, useNodesStore } from '@/lib/locations/nodes-store';
import type { SessionMenuSlots } from './sessionMenuSlots';

export function SessionMachineMoveItems({ Item, directory, source, projectLabel, sessionId, title }: {
  Item: SessionMenuSlots['Item'];
  directory: string;
  source: string | null;
  projectLabel: string;
  sessionId: string;
  title: string;
}) {
  const { t } = useI18n();
  const machines = useMachines();
  const { activityFor } = useMachineList();
  const nodes = useNodesStore((state) => state.nodes);
  const holding = new Set(nodeProjectsOn(nodes, directory).map(({ node }) => node.id));
  const section = t('machineWork.move.otherMachines');
  return (
    <div role="group" aria-label={section} className="mt-1">
      <div className="px-2 py-1 typography-meta text-muted-foreground" aria-hidden>{section}</div>
      {source && (
        <Item onClick={() => openMachineWorkDialog({ kind: 'move-session', sessionId, title, source, machineId: 'local' })}>
          <MachineIcon nodeId={null} className="me-1 h-4 w-4" />
          <span>{t('settings.machines.thisComputer')}<MachineStateLine activity={activityFor(null)} /></span>
        </Item>
      )}
      {machines.filter((machine) => machine.id !== source).map((machine) => {
        const missing = source === null && !holding.has(machine.id);
        const unavailable = machine.reach !== 'online';
        return (
          <Item key={machine.id} disabled={unavailable} onClick={() => {
            if (unavailable) return;
            if (missing) {
              openMachineWorkDialog({ kind: 'use-project', directory, label: projectLabel, machineId: machine.id, next: { kind: 'move', sessionId, title } });
            } else {
              openMachineWorkDialog({ kind: 'move-session', sessionId, title, machineId: machine.id, source });
            }
          }}>
            <MachineIcon nodeId={machine.id} className="me-1 h-4 w-4" />
            <span dir="auto" className="min-w-0 truncate">{machine.name || t('sessions.sidebar.grouping.machineUnnamed')}
              <MachineStateLine activity={unavailable ? undefined : activityFor(machine.id)} />
            </span>
            {unavailable || missing ? <span className="ms-auto shrink-0 typography-micro text-muted-foreground">
              {[missing ? t('machineWork.move.projectMissing') : null, unavailable ? t('machineWork.picker.offline') : null].filter(Boolean).join(' · ')}
            </span> : null}
          </Item>
        );
      })}
    </div>
  );
}
