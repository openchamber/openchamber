import React from 'react';
import { listMachines, MachineRequestError, type Machine, type MachineActivity } from '@/lib/locations/nodes-api';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { everyDelay } from '@/lib/timing/everyDelay';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';

type MachineList = {
  machines: Machine[] | null;
  localActivity?: MachineActivity;
  error: Error | null;
};

export function useMachineList(enabled = true) {
  const [list, setList] = React.useState<MachineList>({ machines: null, error: null });
  const activeRequest = React.useRef<AbortController | null>(null);
  const mounted = React.useRef(false);

  const refresh = React.useCallback(async () => {
    const isCurrentRuntime = captureRuntimeInstance();
    const request = new AbortController();
    activeRequest.current = request;
    try {
      const { nodes: machines, localActivity } = await listMachines(request.signal);
      if (!request.signal.aborted && isCurrentRuntime()) setList({ machines, localActivity, error: null });
    } catch (error) {
      if (!request.signal.aborted && isCurrentRuntime()) {
        setList((current) => ({ ...current, error: error instanceof Error ? error : new Error('Machine list request failed') }));
        if (error instanceof MachineRequestError && error.code === 'enterprise_mode') void useEnterprisePolicyStore.getState().load();
      }
    } finally {
      if (activeRequest.current === request) activeRequest.current = null;
    }
  }, []);

  React.useEffect(() => {
    if (!enabled) {
      setList({ machines: null, error: null });
      return;
    }
    mounted.current = true;
    void refresh();
    const stop = everyDelay(5_000, () => {
      if (!activeRequest.current) void refresh();
    });
    return () => {
      mounted.current = false;
      stop();
      activeRequest.current?.abort();
    };
  }, [enabled, refresh]);

  const applyChange = (id: string, change: (machine: Machine | undefined) => Machine | null | undefined) => {
    if (!mounted.current) return;
    activeRequest.current?.abort();
    setList((current) => {
      if (current.machines === null) return current;
      const previous = current.machines.find((machine) => machine.id === id);
      const updated = change(previous);
      const machines = previous
        ? current.machines.flatMap((machine) => machine.id === id ? updated ?? [] : machine)
        : updated ? [...current.machines, updated] : current.machines;
      return { ...current, machines };
    });
    void refresh();
  };

  const activityFor = (id: string | null) => list.error ? undefined : !id || id === 'local'
    ? list.localActivity : machineActivity(list.machines?.find(machine => machine.id === id));
  return { ...list, applyChange, activityFor };
}

export function machineActivity(machine?: Machine | null): MachineActivity {
  if (machine?.reach !== 'online') return undefined;
  const count = machine.running ?? machine.slots?.busy;
  return machine.activity ?? (count ? { kind: 'running', count } : undefined);
}
