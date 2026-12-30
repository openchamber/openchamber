import React from 'react';

import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import {
  checkMachineUpdate,
  machineUpdateSupport,
  startMachineUpdate,
  useMachineUpdateConfirm,
  useMachineUpdateStore,
  type MachineUpdateCheck,
  type MachineUpdateRun,
} from '@/lib/locations/machine-update';
import type { Machine } from '@/lib/locations/nodes-api';
import { everyDelay } from '@/lib/timing/everyDelay';

const CHECK_REFRESH_MS = 60_000;

type Translate = ReturnType<typeof useI18n>['t'];
export type UpdatableMachine = Pick<Machine, 'id' | 'name' | 'reach' | 'last' | 'linked' | 'running' | 'slots'>;
type FailedRun = Extract<MachineUpdateRun, { phase: 'failed' }>;

export const machineUpdateFailureText = (t: Translate, name: string, run: FailedRun) => {
  if (run.reason === 'install') {
    return run.version
      ? t('machineUpdate.failure.installVersion', { machine: name, version: run.version })
      : t('machineUpdate.failure.install', { machine: name });
  }
  if (run.reason === 'unchanged' && run.version) return t('machineUpdate.failure.unchanged', { machine: name, version: run.version });
  if (run.reason === 'timeout') return t('machineUpdate.failure.timeout', { machine: name });
  return run.error ?? t('machineUpdate.failure.request', { machine: name });
};

export const machineUpdateBlockedText = (t: Translate, name: string, check: Extract<MachineUpdateCheck, { kind: 'blocked' }>) => {
  if (check.block === 'enterprise') return t('machineUpdate.blocked.enterprise', { machine: name });
  if (check.block === 'opencode-version' && check.requiredOpenCode) {
    return t('machineUpdate.blocked.openCode', { machine: name, version: check.requiredOpenCode });
  }
  return t('machineUpdate.blocked.onMachine', { machine: name, latest: check.latest ?? '' });
};

export function useMachineUpdate(machine: UpdatableMachine | null | undefined) {
  const support = machine ? machineUpdateSupport(machine) : null;
  const id = machine?.id ?? null;
  const check = useMachineUpdateStore((state) => (id ? state.checks[id]?.result ?? null : null));
  const run = useMachineUpdateStore((state) => (id ? state.runs[id] ?? null : null));
  React.useEffect(() => {
    if (!id || support !== 'remote') return;
    void checkMachineUpdate(id);
    return everyDelay(CHECK_REFRESH_MS, () => { void checkMachineUpdate(id); });
  }, [id, support]);
  const running = run?.phase === 'installing' || run?.phase === 'restarting';
  const queued = run?.phase === 'queued';
  return { support, check, run, running, canUpdate: support === 'remote' && !running && !queued && check?.kind === 'available' };
}

export function useRequestMachineUpdate(onMachineChange?: (machine: Machine) => void) {
  const { t } = useI18n();
  return React.useCallback((machine: UpdatableMachine) => {
    const start = () => {
      void startMachineUpdate(machine.id).then((outcome) => {
        if (outcome.kind === 'cancelled') return;
        if ((outcome.kind === 'updated' || outcome.kind === 'failed') && outcome.machine) onMachineChange?.(outcome.machine);
        if (outcome.kind === 'updated') {
          toast.success(outcome.version
            ? t('machineUpdate.toast.updated', { machine: machine.name, version: outcome.version })
            : t('machineUpdate.toast.updatedNoVersion', { machine: machine.name }));
        } else if (outcome.kind === 'queued') {
          toast.info(t('machineUpdate.status.queued', { machine: machine.name }));
        } else {
          toast.error(t('machineUpdate.toast.failed', { machine: machine.name }), { description: machineUpdateFailureText(t, machine.name, outcome.run) });
        }
      });
    };
    const busy = machine.running ?? machine.slots?.busy ?? 0;
    if (busy > 0) useMachineUpdateConfirm.setState({ pending: { name: machine.name, busy, start } });
    else start();
  }, [onMachineChange, t]);
}
